import { useEffect, useRef, useState } from "react";
import { errorMessage } from "./api-error";
import Shell from "./Shell";

export default function DeviceCheck({ onReady, onCancel, pending, startError }: { onReady: (textOnly: boolean) => void; onCancel: () => void; pending: boolean; startError: unknown }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [consent, setConsent] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      mediaRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);
  async function checkDevices() {
    setChecking(true);
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera and microphone access is not supported in this browser.");
      const media = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      if (!mountedRef.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaRef.current?.getTracks().forEach((track) => track.stop());
      mediaRef.current = media;
      setStream(media);
    } catch (deviceError) {
      setError(deviceError instanceof Error ? deviceError.message : "Camera or microphone permission was denied.");
    } finally {
      setChecking(false);
    }
  }
  return <Shell><p className="context-label">Interview setup</p><h1 className="mt-2 text-4xl font-semibold">Before you begin</h1><p className="mt-3 text-slate-400">You can type every answer without camera or microphone access. A new timer starts when you begin the interview. If resuming, your existing deadline still applies.</p><div className="mt-8 grid gap-6 lg:grid-cols-2"><section className="card"><h2 className="text-xl font-semibold">Optional device check</h2><p className="mt-2 text-sm text-slate-400">Choose Check camera and microphone to request access for a preview. The camera preview stays in your browser and is not uploaded.</p>{stream ? <video ref={videoRef} className="mt-5 aspect-video w-full rounded-xl bg-black object-cover" autoPlay muted playsInline /> : <div className="mt-5 grid aspect-video place-items-center rounded-xl border border-dashed border-slate-700 bg-slate-950 text-sm text-slate-500">Preview appears here after permission is granted.</div>}<button className="button mt-4" type="button" onClick={checkDevices} disabled={checking || pending}>{checking ? "Checking devices…" : stream ? "Check again" : "Check camera and microphone"}</button>{error && <p role="alert" className="mt-3 text-sm text-rose-400">{error}</p>}</section><section className="card"><h2 className="text-xl font-semibold">Instructions and consent</h2><ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-slate-300"><li>Each question has its own countdown. Submit before it reaches zero or your draft will be discarded and the question will score zero.</li><li>The next question starts automatically. Both timers continue while you are offline, including during a refresh.</li><li>You can hear a question, replay it, or mute narration without muting your microphone.</li><li>Voice transcription is optional in supported browsers. Choose text only to keep the microphone off.</li><li>Your submitted transcript is saved and cannot be edited afterward.</li></ul><label className="mt-6 flex cursor-pointer items-start gap-3 rounded-xl border border-slate-700 p-4"><input className="mt-1 size-5 accent-cyan-400" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span className="text-sm">I understand the time limits and that the company can review my submitted answers.</span></label><button className="button mt-5 w-full" type="button" onClick={() => onReady(true)} disabled={!consent || pending}>{pending ? "Opening interview..." : "Begin with text only"}</button>
    {stream && <button className="button mt-3 w-full" type="button" onClick={() => onReady(false)} disabled={!consent || checking || pending}>Begin with voice enabled</button>}{Boolean(startError) && <p role="alert" className="mt-3 text-sm text-rose-400">{errorMessage(startError)}</p>}<button className="mt-4 w-full text-sm text-cyan-300" type="button" onClick={onCancel} disabled={pending}>Back to interviews</button></section></div></Shell>;
}
