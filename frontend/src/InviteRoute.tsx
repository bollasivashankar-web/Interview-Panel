import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { captureInvitationToken, clearPendingInvitationToken } from "./invitation";
import { api, supabase } from "./lib";
import GlassNavbar from "./GlassNavbar";
import { errorMessage } from "./api-error";

function AcceptInvite({ token }: { token: string | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [retryVersion, setRetryVersion] = useState(0);
  const acceptanceStarted = useRef(false);
  const [message, setMessage] = useState(token ? "Accepting your invitation…" : "Invitation token is missing.");
  useEffect(() => {
    if (!token || acceptanceStarted.current) return;
    acceptanceStarted.current = true;
    const accept = () => api("/api/v1/invitations/accept", {
      method: "POST", body: JSON.stringify({ token }),
    });
    // Retry a lost response once. HTTP rejections stay visible to the candidate.
    accept().catch((error) => {
      if (error instanceof TypeError || error instanceof SyntaxError) return accept();
      throw error;
    }).then(async () => {
      clearPendingInvitationToken(localStorage);
      sessionStorage.removeItem("invite_token");
      await queryClient.invalidateQueries({ queryKey: ["sessions"] });
      navigate("/candidate", { replace: true });
    }).catch((error) => setMessage(errorMessage(error)));
  }, [token, navigate, queryClient, retryVersion]);
  const failed = Boolean(token && message !== "Accepting your invitation…");
  return <div className="auth-layout"><GlassNavbar publicPage /><main className="invite-main"><div className="card max-w-lg" role="status"><p>{message}</p>{failed && <><p className="mt-3 text-sm text-slate-400">Use the exact email address that received this invitation, or ask the company to send a new link if it expired.</p><div className="mt-5 flex flex-wrap gap-3"><button className="button" type="button" onClick={() => { acceptanceStarted.current = false; setMessage("Accepting your invitation…"); setRetryVersion((version) => version + 1); }}>Retry invitation</button><button className="text-sm text-cyan-300" type="button" onClick={async () => { await supabase.auth.signOut(); navigate("/login"); }}>Sign out and try another account</button></div></>}{(failed || !token) && <button className="mt-5 text-sm text-cyan-300" type="button" onClick={() => { clearPendingInvitationToken(localStorage); sessionStorage.removeItem("invite_token"); navigate("/candidate", { replace: true }); }}>Back to my interviews</button>}</div></main></div>;
}
export default function InviteRoute({ signedIn }: { signedIn: boolean }) {
  const [token] = useState(() => {
    const pendingToken = captureInvitationToken(window.location.hash, localStorage);
    if (window.location.hash) window.history.replaceState({}, "", "/invite");
    return pendingToken;
  });
  return signedIn ? <AcceptInvite token={token} /> : <Navigate to="/login" replace />;
}
