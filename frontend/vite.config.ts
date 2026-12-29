import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { assertEndpoint, assertPublicSupabaseKey } from "./src/public-config.ts";

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  if (command === "build") {
    for (const key of ["VITE_API_URL", "VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"]) {
      if (!env[key]?.trim()) throw new Error("Missing production configuration " + key);
      if (key.endsWith("_URL")) assertEndpoint(key, env[key]);
    }
  }
  assertPublicSupabaseKey(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "");
  return {
  plugins: [react()],
  server: { port: 5173 },
  };
});

