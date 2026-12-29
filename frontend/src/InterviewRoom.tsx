import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "./lib";
import { errorMessage } from "./api-error";
import Shell from "./Shell";

type AttemptQuestion = { id: string; text: string; position: number; time_limit_seconds: number };
export type Attempt = { id: string; assignment_id: string; attempt_number: number; status: string; started_at: string; deadline_at: string; configuration_snapshot: { duration_minutes: number; questions: AttemptQuestion[] }; answered_question_ids: string[]; timed_out_ids: string[]; question_deadline: string | null; server_time: string };
type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechRecognitionEventLike = { resultIndex: number; results: ArrayLike<SpeechResult> };
type SpeechRecognitionInstance = { continuous: boolean; interimResults: boolean; lang: string; onresult: ((event: SpeechRecognitionEventLike) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void };
type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;
declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}
export default function InterviewRoom({ attempt, textOnly }: { attempt: Attempt; textOnly: boolean }) {
  const questions = attempt.configuration_snapshot.questions;
  const [state, setState] = useState(() => ({ progress: attempt, skew: Date.now() - Date.parse(attempt.server_time) }));
  const answered = new Set(state.progress.answered_question_ids);
  const firstUnanswered = questions.findIndex((question) => !answered.has(question.id) && !state.progress.timed_out_ids.includes(question.id));
  const questionIndex = firstUnanswered < 0 ? questions.length : firstUnanswered;
  const client = useQueryClient();
  const draftKey = ["draft", attempt.id];
  const draft = client.getQueryData<{ questionId: string; value: string }>(draftKey);
  const [answer, setAnswer] = useState(() => draft && draft.questionId === questions[questionIndex]?.id ? draft.value : "");
  const [narrationEnabled, setNarrationEnabled] = useState(!textOnly);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [completed, setCompleted] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const question = questions[questionIndex];
  const secondsLeft = Math.max(0, Math.ceil((new Date(attempt.deadline_at).getTime() - clock + state.skew) / 1000));
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!question || !narrationEnabled || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(question.text));
    return () => window.speechSynthesis.cancel();
  }, [question, narrationEnabled]);
  useEffect(() => () => {
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null;
      recognitionRef.current.stop();
    }
  }, []);
  useEffect(() => {
    if (completed || secondsLeft <= 0) {
      if (recognitionRef.current) {
        recognitionRef.current.onresult = null;
        recognitionRef.current.stop();
      }
      window.speechSynthesis?.cancel();
    }
  }, [completed, secondsLeft]);
  const remaining = state.progress.question_deadline
    ? Math.max(0, Math.ceil((Date.parse(state.progress.question_deadline) - clock + state.skew) / 1000)) : 0;
  const expired = secondsLeft <= 0;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [question, completed, expired]);
  useEffect(() => {
    const queryKey = ["draft", attempt.id];
    if (!question || !answer || completed || expired) {
      client.removeQueries({ queryKey, exact: true });
      return;
    }
    client.setQueryData(queryKey, { questionId: question.id, value: answer });
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [client, attempt.id, question, answer, completed, expired]);
  function advance(progress: Attempt) {
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null;
      recognitionRef.current.stop();
    }
    setListening(false);
    setState({ progress, skew: Date.now() - Date.parse(progress.server_time) });
    if (question && (progress.answered_question_ids.includes(question.id) || progress.timed_out_ids.includes(question.id))) {
      setAnswer("");
    }
  }
  const readProgress = () => api<Attempt>(`/api/v1/sessions/${attempt.id}/progress`);
  const submitAnswer = useMutation({
    mutationFn: async () => {
      const id = question.id;
      try {
        return await api<{ progress: Attempt }>(`/api/v1/sessions/${attempt.id}/answers`, {
          method: "POST", body: JSON.stringify({ question_id: id, transcript: answer.trim() }),
        });
      } catch (error) {
        // A response can be lost after commit. Keep the draft until the server confirms progress.
        const progress = await readProgress().catch(() => null);
        if (progress && (progress.answered_question_ids.includes(id) || progress.timed_out_ids.includes(id))) {
          return { progress };
        }
        throw error;
      }
    },
    onSuccess: ({ progress }) => advance(progress),
  });
  const { mutate: refresh, isPending: refreshing, error: refreshError } = useMutation({
    mutationFn: readProgress,
    onSuccess: advance,
  });
  useEffect(() => {
    if (question && !remaining && secondsLeft > 0 && !submitAnswer.isPending && !refreshing && !refreshError) refresh();
  }, [question, remaining, secondsLeft, submitAnswer.isPending, refreshing, refreshError, refresh]);
  const complete = useMutation({
    mutationFn: async () => {
      try {
        await api(`/api/v1/sessions/${attempt.id}/complete`, { method: "POST" });
      } catch (error) {
        const progress = await readProgress().catch(() => null);
        if (progress?.status !== "completed") throw error;
      }
    },
    onSuccess: () => setCompleted(true),
  });
  function speakQuestion() {
    if (!question || !("speechSynthesis" in window)) return setVoiceError("Question narration is not supported in this browser.");
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(question.text));
  }
  function toggleVoiceAnswer() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) return setVoiceError("Live voice transcription is unavailable here. Type your answer instead.");
    setVoiceError("");
    const recognition = new Recognition();
    const existingAnswer = answer.trim();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "en-US";
    recognition.onresult = (event) => {
      let spoken = "";
      for (let index = 0; index < event.results.length; index += 1) spoken += `${event.results[index][0].transcript} `;
      setAnswer([existingAnswer, spoken.trim()].filter(Boolean).join(" ").slice(0, 50_000));
    };
    recognition.onerror = () => { setVoiceError("Voice transcription stopped. Check microphone permission or type your answer."); setListening(false); };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    window.speechSynthesis?.cancel();
    try {
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setVoiceError("Voice transcription could not start. Try again or type your answer.");
    }
  }
  if (completed) return <Shell><div className="card mx-auto max-w-2xl text-center"><div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-400/15 text-2xl text-emerald-300"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m5 12 5 5L20 7" /></svg></div><h1 ref={heading} tabIndex={-1} className="mt-5 text-3xl font-semibold">Interview submitted</h1><p className="mt-3 text-slate-400">Your answers were saved successfully. You may now close this page.</p></div></Shell>;
  if (secondsLeft <= 0) return <Shell><div className="card mx-auto max-w-2xl"><h1 ref={heading} tabIndex={-1} className="text-3xl font-semibold">Interview time ended</h1><p className="mt-3 text-slate-400">The server deadline has passed. Contact the company if a technical problem prevented completion.</p></div></Shell>;
  const minutes = Math.floor(secondsLeft / 60).toString().padStart(2, "0");
  const seconds = (secondsLeft % 60).toString().padStart(2, "0");
  const progress = questions.length ? Math.round((answered.size / questions.length) * 100) : 0;
  return <Shell>
    <p className="sr-only" role="status">{state.progress.timed_out_ids.length > 0 && `${state.progress.timed_out_ids.length} timed out. `}{question ? `Question ${questionIndex + 1} of ${questions.length}` : "Questions finished"}</p>
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="context-label">Interview in progress</p><h1 className="mt-2 text-3xl font-semibold">Attempt {attempt.attempt_number}</h1></div><div className="deadline"><p className="text-xs text-slate-400">Time remaining</p><p className="mt-1 font-mono text-2xl font-semibold text-cyan-300" role="timer">{minutes}:{seconds}</p></div></div><div className="mt-6 h-1 overflow-hidden bg-slate-800"><div className="h-full bg-cyan-400" style={{ width: `${progress}%` }} /></div><p className="mt-2 text-sm text-slate-400">{answered.size} of {questions.length} answers saved{state.progress.timed_out_ids.length > 0 && ` · ${state.progress.timed_out_ids.length} timed out`}</p>{question ? <section className="card mt-6"><div className="flex flex-col justify-between gap-3 sm:flex-row"><div><p className="question-index">Question {questionIndex + 1} of {questions.length}</p><p className="mt-1 text-sm text-slate-400">Question time remaining: {remaining}s{refreshError && <button type="button" onClick={() => refresh()}>Retry loading question</button>}</p></div><div className="flex gap-3"><button className="text-sm font-medium text-cyan-300" type="button" onClick={() => setNarrationEnabled((enabled) => !enabled)}>{narrationEnabled ? "Mute narration" : "Enable narration"}</button><button className="text-sm font-medium text-cyan-300" type="button" onClick={speakQuestion}>Replay question</button></div></div><h2 id="question-prompt" ref={heading} tabIndex={-1} className="mt-6 text-2xl font-semibold leading-relaxed">{question.text}</h2><label className="mt-6 block"><span className="label">Your answer transcript</span><textarea aria-describedby="question-prompt" className="input min-h-44 py-3" value={answer} onChange={(event) => setAnswer(event.target.value)} maxLength={50_000} placeholder={textOnly ? "Type your answer here…" : "Speak your answer or type it here…"} disabled={!remaining || submitAnswer.isPending} /></label><div className="mt-4 flex flex-wrap gap-3">{!textOnly && <button className={`button secondary ${listening ? "voice-active" : ""}`} type="button" onClick={toggleVoiceAnswer} disabled={!remaining || submitAnswer.isPending}>{listening ? "Stop listening" : "Start voice answer"}</button>}<button className="button" type="button" onClick={() => submitAnswer.mutate()} disabled={!remaining || !answer.trim() || listening || submitAnswer.isPending}>{submitAnswer.isPending ? "Saving answer…" : questionIndex === questions.length - 1 ? "Save final answer" : "Submit and continue"}</button></div><p className="mt-3 text-xs text-slate-500">Review your answer before submitting.</p>{voiceError && <p role="alert" className="mt-3 text-sm text-amber-300">{voiceError}</p>}{submitAnswer.error && <p role="alert" className="mt-3 text-sm text-rose-400">{errorMessage(submitAnswer.error)}</p>}</section> : <section className="card mt-6 text-center"><h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold">{state.progress.timed_out_ids.length ? "Interview questions finished" : "All answers are saved"}</h2><p className="mt-2 text-slate-400">Submit the interview to finish. This action cannot be undone.</p><button className="button mt-5" type="button" onClick={() => complete.mutate()} disabled={complete.isPending}>{complete.isPending ? "Submitting interview…" : "Complete interview"}</button>{complete.error && <p role="alert" className="mt-3 text-sm text-rose-400">{errorMessage(complete.error)}</p>}</section>}</Shell>;
}
