import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { getPendingInvitationToken } from "./invitation";
import { api } from "./lib";
import { errorMessage } from "./api-error";
import Shell from "./Shell";
import DeviceCheck from "./DeviceCheck";
import InterviewRoom from "./InterviewRoom";

import type { Attempt } from "./InterviewRoom";
type Session = { id: string; template_id: string; available_until: string };
export default function Candidate() {
  const pendingInvitation = getPendingInvitationToken(localStorage);
  const [offset, setOffset] = useState(0);
  const sessions = useQuery({ queryKey: ["sessions", offset], queryFn: () => api<Session[]>(`/api/v1/sessions?offset=${offset}&limit=21`) });
  const [textOnly, setTextOnly] = useState(true);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: (id: string) => api<Attempt>(`/api/v1/sessions/${id}/attempts`, { method: "POST" }),
    onSuccess: (startedAttempt) => { setAttempt(startedAttempt); setSelectedSession(null); },
  });
  if (pendingInvitation) return <Navigate to="/invite" replace />;
  if (attempt) return <InterviewRoom key={attempt.id} attempt={attempt} textOnly={textOnly} />;
  if (selectedSession) return <DeviceCheck pending={start.isPending} startError={start.error} onReady={(typed) => { setTextOnly(typed); start.mutate(selectedSession); }} onCancel={() => { setSelectedSession(null); start.reset(); }} />;
  return <Shell><p className="context-label">Candidate portal</p><h1 className="mt-2 text-4xl font-semibold">Your interviews</h1><p className="mt-3 text-slate-400">Select an interview to start or resume it. Refreshing keeps your original deadline.</p><div className="mt-8 grid gap-4">{sessions.isPending && <p role="status" className="text-slate-400">Loading your interviews...</p>}{sessions.data?.slice(0, 20).map((session, index) => <article className="card flex flex-col justify-between gap-4 sm:flex-row sm:items-center" key={session.id}><div className="assignment">
    <span className="folio" aria-hidden="true">{String(offset + index + 1).padStart(2, "0")}</span>
    <div><h2>Interview assignment</h2><span className="due-label">Available until</span>
    <time dateTime={session.available_until}>{new Date(session.available_until).toLocaleString(undefined, {
      month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short"
    })}</time></div>
  </div><button className="button" onClick={() => { start.reset(); setSelectedSession(session.id); }} disabled={start.isPending}>{start.isPending ? "Opening…" : "Start or resume"}</button></article>)}<nav className="flex gap-4">{offset > 0 && <button className="button" onClick={() => setOffset(offset - 20)}>Previous</button>}{sessions.data && sessions.data.length > 20 && <button className="button" onClick={() => setOffset(offset + 20)}>Next</button>}</nav>{offset === 0 && sessions.isSuccess && !sessions.data.length && <section className="card max-w-3xl"><h2 className="text-xl font-semibold">Your first interview starts with an invitation</h2><p className="mt-3 text-slate-400">No accepted interview invitations are linked to this account yet. Open the invitation link sent by the company and sign in using the same email address that received it.</p><ol className="mt-5 list-decimal space-y-2 pl-5 text-sm text-slate-300"><li>Check your inbox and spam folder for an InterviewOS invitation.</li><li>Open its private link to accept the invitation.</li><li>Return here to check your devices and begin the interview.</li></ol><p className="mt-5 text-sm text-slate-400">If you have no invitation, ask the company to send one. If a link has expired, request a replacement.</p><div className="mt-6 flex flex-wrap items-center gap-4"><button className="button" type="button" onClick={() => sessions.refetch()} disabled={sessions.isFetching}>{sessions.isFetching ? "Checking…" : "Refresh interviews"}</button></div></section>}{sessions.error && <p role="alert" className="text-rose-400">{sessions.error.message}</p>}{start.error && <p role="alert" className="text-rose-400">{errorMessage(start.error)}</p>}</div></Shell>;
}
