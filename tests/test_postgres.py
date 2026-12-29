"""Run against a dedicated test database. All tables live in a temporary schema."""
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from backend.auth import current_principal
from backend.database import Base, get_db
from backend.main import app
from backend.schemas import AnswerEvaluationBatch
from test_workflow import auth, bootstrap, fake_principal


def test_concurrent_migrations():
    url = os.getenv("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set TEST_POSTGRES_URL to run PostgreSQL migration checks")
    engine = create_engine(url)
    assert engine.url.get_backend_name() == "postgresql" and engine.url.database.endswith("_test")
    schema = "release_" + uuid4().hex
    with engine.begin() as conn:
        conn.execute(CreateSchema(schema))
    try:
        env = dict(os.environ, DATABASE_URL=url, PGOPTIONS=f"-c search_path={schema}")

        def migrate(_):
            subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"],
                           env=env, check=True, timeout=90)

        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(migrate, range(3)))
        with engine.connect() as conn:
            assert conn.exec_driver_sql(f"SELECT count(*) FROM {schema}.alembic_version").scalar_one() == 1
    finally:
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
        engine.dispose()


@pytest.fixture
def postgres_client():
    url = os.getenv("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set TEST_POSTGRES_URL to run PostgreSQL concurrency checks")
    engine = create_engine(url, pool_timeout=5)
    assert engine.url.get_backend_name() == "postgresql" and engine.url.database.endswith("_test")
    schema = "panel_" + uuid4().hex
    isolated = engine.execution_options(schema_translate_map={None: schema})

    def session():
        with Session(isolated, autoflush=False, expire_on_commit=False) as db:
            yield db

    with engine.begin() as conn:
        conn.execute(CreateSchema(schema))
    try:
        Base.metadata.create_all(isolated)
        app.dependency_overrides[get_db] = session
        app.dependency_overrides[current_principal] = fake_principal
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
        engine.dispose()


def test_concurrent_interview(postgres_client, monkeypatch):
    client = postgres_client
    owner, _, job, interview = bootstrap(client, "owner", "owner@example.com", "Concurrency")
    candidate = auth("candidate", "candidate@example.com")
    invitation = client.post("/api/v1/invitations", headers=owner, json={
        "email": "candidate@example.com", "job_id": job["id"], "template_id": interview["id"]})

    def race(path, body=None):
        barrier = Barrier(2)

        def post():
            barrier.wait(timeout=10)
            return client.post("/api/v1/" + path, headers=candidate, json=body)

        with ThreadPoolExecutor(2) as pool:
            return sorted([future.result() for future in [pool.submit(post), pool.submit(post)]],
                          key=lambda response: response.status_code)

    accepted, duplicate = race("invitations/accept", {"token": invitation.json()["token"]})
    assert (accepted.status_code, duplicate.status_code) == (200, 200)
    assert accepted.json() == duplicate.json()
    first, second = race(f"sessions/{accepted.json()['id']}/attempts")
    attempt = first.json()
    assert attempt["id"] == second.json()["id"]
    question = attempt["configuration_snapshot"]["questions"][0]["id"]
    path = f"sessions/{attempt['id']}"
    answers = race(path + "/answers", {"question_id": question, "transcript": "Atomic writes."})
    assert [answer.status_code for answer in answers] == [201, 409]
    assert client.post("/api/v1/" + path + "/complete", headers=candidate).status_code == 200
    started, release = Event(), Event()
    calls = []

    def evaluate(self, items):
        calls.append(items)
        started.set()
        assert release.wait(10)
        return AnswerEvaluationBatch(evaluations=[dict(question_id=question, score=7, feedback="Clear explanation.")])

    monkeypatch.setattr("backend.api.OpenRouterEvaluationProvider.evaluate", evaluate)
    endpoint = f"/api/v1/results/{attempt['id']}/evaluate"
    with ThreadPoolExecutor(1) as pool:
        pending = pool.submit(client.post, endpoint, headers=owner)
        try:
            assert started.wait(10)
            assert client.post(endpoint, headers=owner).status_code == 409
        finally:
            release.set()
        assert pending.result().status_code == 200
    assert len(calls) == 1


@pytest.mark.skipif(not os.getenv("TEST_REDIS_URL"), reason="Requires isolated Redis")
def test_shared_ip_load(postgres_client, monkeypatch):
    """Exercise the API, DB pool and real Redis with 200 candidates sharing one IP."""
    from contextlib import contextmanager
    from datetime import timedelta
    from time import perf_counter
    from redis.asyncio import Redis
    from backend import main
    from backend.models import Assignment, Candidate
    from backend.services import now

    redis = Redis.from_url(os.environ["TEST_REDIS_URL"])
    monkeypatch.setattr(main, "redis", redis)
    monkeypatch.setattr(main.settings, "app_env", "production")
    client = postgres_client
    assert client.get("/ready").status_code == 200
    owner, company, _, template = bootstrap(client, "load-owner", "hr@example.com", "Load test")
    with contextmanager(app.dependency_overrides[get_db])() as db:
        candidates = [Candidate(company_id=company["id"], auth_user_id=f"user-{i}", email=f"c{i}@example.com")
                      for i in range(200)]
        db.add_all(candidates)
        db.flush()
        for person in candidates:
            db.add(Assignment(company_id=company["id"], template_id=template["id"], candidate_id=person.id,
                              available_until=now() + timedelta(hours=1)))
        db.commit()

    timings = []
    barrier = Barrier(200)

    def interview(i):
        headers = auth(f"user-{i}", f"c{i}@example.com")
        barrier.wait(timeout=30)

        def request(method, path, **kwargs):
            start = perf_counter()
            response = client.request(method, "/api/v1/sessions" + path, headers=headers, **kwargs)
            timings.append(perf_counter() - start)
            assert response.is_success, response.status_code
            return response.json()

        assignment = request("GET", "")[0]
        attempt = request("POST", f"/{assignment['id']}/attempts")
        question = attempt["configuration_snapshot"]["questions"][0]
        path = "/" + attempt["id"]
        request("POST", path + "/answers", json={"question_id": question["id"], "transcript": "Use a transaction."})
        request("POST", path + "/complete")
        if i % 20 == 0:
            assert client.get("/api/v1/results", headers=owner).is_success

    try:
        with ThreadPoolExecutor(200) as pool:
            list(pool.map(interview, range(200)))
        assert len(timings) == 800
        print(f"200 candidates, 800 candidate requests, p95={sorted(timings)[759]:.3f}s, max={max(timings):.3f}s")
    finally:
        client.portal.call(redis.aclose)


def test_local_provider_journey(postgres_client, monkeypatch):
    """Run real provider adapters against local HTTP fixtures, never external accounts."""
    import json
    import re
    import httpx
    from backend import main

    client = postgres_client
    del app.dependency_overrides[current_principal]
    settings = main.settings
    for name, value in dict(supabase_url="https://auth.invalid", supabase_publishable_key="sb_publishable_mock",
                            email_delivery_mode="resend", email_from="team@example.com", email_test_recipient=None,
                            resend_api_key="local", openrouter_api_key="local", enable_ai_evaluation=True,
                            openrouter_base_url="https://model.invalid").items():
        monkeypatch.setattr(settings, name, value)
    owner = auth("manager", "manager@example.com")
    candidate = auth("candidate", "candidate@example.com")
    users = {owner["Authorization"]: "manager", candidate["Authorization"]: "candidate"}
    inbox = []

    def local(request):
        if request.url.host == "auth.invalid":
            assert request.url.path == "/auth/v1/user"
            identity = users[request.headers["authorization"]]
            return httpx.Response(200, json={"id": identity, "email": identity + "@example.com",
                                             "email_confirmed_at": "2026-01-01T00:00:00Z"})
        payload = json.loads(request.content)
        if request.url.host == "api.resend.com":
            assert payload["to"] == ["candidate@example.com"]
            inbox.append(payload["html"])
            return httpx.Response(200, json={"id": "local-delivery"})
        assert request.url.host == "model.invalid"
        item = json.loads(payload["messages"][1]["content"])["answers"][0]
        assert item["transcript"] == "Use atomic writes."
        result = {"evaluations": [{"question_id": item["question_id"], "score": 8, "feedback": "Clear explanation."}]}
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(result)}}]})

    with httpx.Client(transport=httpx.MockTransport(local)) as transport:
        monkeypatch.setattr("backend.auth.auth_client", transport)
        monkeypatch.setattr("backend.providers.httpx.post", transport.post)
        _, _, job, interview = bootstrap(client, "manager", "manager@example.com", "Local staging")
        invitation = client.post("/api/v1/invitations", headers=owner, json={
            "job_id": job["id"], "template_id": interview["id"], "email": "candidate@example.com"})
        assert invitation.status_code == 201 and not invitation.json().get("token")
        token = re.search(r"/invite#token=([A-Za-z0-9_-]+)", inbox[0])[1]
        assignment = client.post("/api/v1/invitations/accept", headers=candidate, json={"token": token}).json()
        attempt = client.post(f"/api/v1/sessions/{assignment['id']}/attempts", headers=candidate).json()
        path = f"/api/v1/sessions/{attempt['id']}"
        question = attempt["configuration_snapshot"]["questions"][0]
        assert client.post(path + "/answers", headers=candidate, json={
            "question_id": question["id"], "transcript": "Use atomic writes."}).status_code == 201
        assert client.post(path + "/complete", headers=candidate).status_code == 200
        result = client.post(f"/api/v1/results/{attempt['id']}/evaluate", headers=owner)
        assert result.json()["average_score"] == 8
