import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import { candidateConfirmationPath, getPendingInvitationToken, isUnconfirmedEmailError } from "./invitation";
import { supabase } from "./lib";
import GlassNavbar from "./GlassNavbar";

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(8) });
export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const candidateDestination = new URLSearchParams(location.search).get("next") === "candidate";
  const [hasInvitation] = useState(() => Boolean(getPendingInvitationToken(localStorage)));
  const [mode, setMode] = useState<"signin" | "signup">(hasInvitation ? "signup" : "signin");
  const [message, setMessage] = useState("");
  const [messageIsSuccess, setMessageIsSuccess] = useState(false);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState("");
  const [isResending, setIsResending] = useState(false);
  const confirmationRedirectTo = `${window.location.origin}${candidateConfirmationPath(hasInvitation)}`;
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const submit = handleSubmit(async ({ email, password }) => {
    setMessage("");
    setMessageIsSuccess(false);
    if (mode === "signup") {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: confirmationRedirectTo },
      });
      if (error) {
        setMessage(error.message);
      } else if (data.session) {
        navigate(hasInvitation ? "/invite" : "/candidate");
      } else {
        setMessageIsSuccess(true);
        setMessage("Account created. Check your email to confirm it, then return to this browser. If needed, reopen the original invitation link.");
      }
      return;
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setMessage(error.message);
      setUnconfirmedEmail(isUnconfirmedEmailError(error) ? email : "");
    } else navigate(hasInvitation ? "/invite" : (candidateDestination ? "/candidate" : "/company"));
  });
  const resendConfirmation = async () => {
    setIsResending(true);
    setMessage("");
    const { error } = await supabase.auth.resend({ type: "signup", email: unconfirmedEmail, options: { emailRedirectTo: confirmationRedirectTo } });
    setIsResending(false);
    setMessageIsSuccess(!error);
    setMessage(error ? error.message : "Confirmation email sent. Check your inbox and spam folder, then open the confirmation link.");
    if (!error) setUnconfirmedEmail("");
  };
  const switchMode = () => { setMode((current) => current === "signin" ? "signup" : "signin"); setMessage(""); setMessageIsSuccess(false); setUnconfirmedEmail(""); };
  return <div className="auth-layout"><GlassNavbar publicPage /><main className="auth-main"><aside className="auth-intro">
    <h2>{hasInvitation || candidateDestination ? "Your interview guide" : "Structured interviews"}</h2>
    <p>{hasInvitation || candidateDestination
      ? "Use the email address on your invitation to find your interview."
      : "Set up an interview, invite candidates and review their answers in one workspace."}</p>
    <ol className="intro-steps">
      {(hasInvitation || candidateDestination ? [
        ["Open your invitation", "Sign in with the email that received it"],
        ["Choose how to answer", "Type your answers or use voice transcription"],
        ["Submit your interview", "Save each answer before its timer ends"],
      ] : [
        ["Prepare questions", "Create a job and approve the questions for it"],
        ["Invite candidates", "Send a private link and set a deadline"],
        ["Review answers", "Read each transcript alongside its score"],
      ]).map(([title, detail], index) => <li key={title}>
        <span className="folio" aria-hidden="true">0{index + 1}</span>
        <div><strong>{title}</strong><p>{detail}</p></div>
      </li>)}
    </ol>
  </aside><section className="card auth-card w-full max-w-md"><p className="mb-2 context-label">{hasInvitation ? "Candidate invitation" : (candidateDestination ? "Candidate portal" : "Company workspace")}</p><h1 className="text-3xl font-semibold">{mode === "signup" ? "Create your account" : "Sign in"}</h1><p className="mt-2 text-slate-400">{hasInvitation ? (mode === "signup" ? "Use the same email address that received the invitation." : "Sign in with the invited candidate account.") : (candidateDestination ? "Sign in to view your assigned interviews." : "Use your verified company account.")}</p><form onSubmit={submit} className="mt-8 space-y-4"><label className="block"><span className="label">Email</span><input className="input" type="email" autoComplete="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "login-email-error" : undefined} {...register("email")} />{errors.email && <small id="login-email-error" className="text-rose-400" role="alert">{errors.email.message}</small>}</label><label className="block"><span className="label">Password</span><input className="input" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "login-password-error" : undefined} {...register("password")} />{errors.password && <small id="login-password-error" className="text-rose-400" role="alert">{errors.password.message}</small>}</label>{message && <p role={messageIsSuccess ? "status" : "alert"} className={`text-sm ${messageIsSuccess ? "text-emerald-300" : "text-rose-400"}`}>{message}</p>}{unconfirmedEmail && <button className="w-full text-sm font-medium text-cyan-300 hover:text-cyan-200" type="button" onClick={resendConfirmation} disabled={isResending}>{isResending ? "Sending confirmation…" : "Resend confirmation email"}</button>}<button className="button w-full" disabled={isSubmitting}>{isSubmitting ? (mode === "signup" ? "Creating account…" : "Signing in…") : (mode === "signup" ? "Create candidate account" : "Sign in")}</button></form><button className="mt-6 block w-full text-center text-sm text-cyan-300" type="button" onClick={switchMode}>{mode === "signup" ? "Already have an account? Sign in" : "New candidate? Create an account"}</button>{!hasInvitation && mode === "signup" && <p className="mt-3 text-center text-xs text-slate-500">Candidate interviews require an invitation from the company.</p>}{!hasInvitation && <Link className="mt-4 block text-center text-sm text-slate-400 hover:text-white" to={candidateDestination ? "/login" : "/login?next=candidate"}>{candidateDestination ? "Company sign in" : "Candidate portal"}</Link>}</section></main></div>;
}
