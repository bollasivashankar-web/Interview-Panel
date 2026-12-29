export function assertPublicSupabaseKey(value: string) {
  if (value.startsWith("sb_secret_")) throw new Error("A privileged Supabase key cannot be used in frontend configuration.");
  if (value.split(".").length === 3) {
    let role: unknown;
    try {
      const payload = value.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      role = JSON.parse(atob(payload)).role;
    } catch { throw new Error("Invalid public Supabase key configuration."); }
    if (role !== "anon") throw new Error("Only a public anonymous legacy Supabase key can be used in the frontend.");
  }
}

export function assertEndpoint(key: string, value: string) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error(key + " requires HTTPS outside loopback");
  }
}

export function apiBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, "");
}
