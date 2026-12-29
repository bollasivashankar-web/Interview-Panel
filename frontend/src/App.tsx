import { useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { hasE2ESession, supabase } from "./lib";
import { sessionBoundary } from "./session";
import Candidate from "./Candidate";
import InviteRoute from "./InviteRoute";

const Login = lazy(() => import("./Login"));
const Company = lazy(() => import("./Company"));

function App() {
  const location = useLocation();
  const [ready, setReady] = useState(hasE2ESession);
  const [userId, setUserId] = useState<string | null>(hasE2ESession ? "e2e" : null);
  const signedIn = Boolean(userId);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (hasE2ESession) return;
    const updateSession = sessionBoundary(queryClient, (id) => {
      setUserId(id);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => updateSession(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, [queryClient]);
  if (!ready) return <div className="grid min-h-screen place-items-center">Loading…</div>;
  return <Suspense fallback={<p role="status">Loading…</p>}><Routes key={userId ?? "anonymous"}><Route path="/login" element={<Login />} /><Route path="/invite" element={<InviteRoute signedIn={signedIn} />} /><Route path="/company" element={signedIn ? <Company /> : <Navigate to="/login" replace />} /><Route path="/candidate" element={signedIn ? <Candidate key={location.key} /> : <Navigate to="/login?next=candidate" replace />} /><Route path="*" element={<Navigate to={signedIn ? "/company" : "/login"} replace />} /></Routes></Suspense>;
}
export default App;
