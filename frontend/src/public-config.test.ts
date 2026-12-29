import { describe, expect, it } from "vitest";
import { apiBaseUrl, assertEndpoint, assertPublicSupabaseKey } from "./public-config";

describe("public Supabase key guard", () => {
  it("accepts public keys and rejects privileged keys before bundling", () => {
    expect(() => assertPublicSupabaseKey("sb_publishable_test")).not.toThrow();
    const token = (role: string) => `header.${btoa(JSON.stringify({ role }))}.signature`;
    expect(() => assertPublicSupabaseKey(token("anon"))).not.toThrow();
    expect(() => assertPublicSupabaseKey("sb_secret_test")).toThrow();
    expect(() => assertPublicSupabaseKey(token("service_role"))).toThrow();
    expect(() => assertPublicSupabaseKey("invalid.jwt.token")).toThrow();
  });
});

it("requires HTTPS for external build endpoints", () => {
  for (const key of ["VITE_SUPABASE_URL", "VITE_API_URL"]) {
    expect(() => assertEndpoint(key, "http://example.com")).toThrow();
    expect(() => assertEndpoint(key, "http://localhost.example.com")).toThrow();
    expect(() => assertEndpoint(key, "http://127.0.0.1:8000")).not.toThrow();
    expect(() => assertEndpoint(key, "https://example.com")).not.toThrow();
  }
});

it("joins API paths with one slash and retains a configured path prefix", () => {
  for (const suffix of ["", "/", "///"]) {
    expect(apiBaseUrl("https://example.com/service" + suffix) + "/api/v1/jobs")
      .toBe("https://example.com/service/api/v1/jobs");
  }
});
