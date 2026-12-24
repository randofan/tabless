import { useCallback, useEffect, useRef, useState } from "react";

const ERRORS: Record<string, string> = {
  "not-allowed": "Chrome can't use the microphone. Allow it from the address bar, then hold Space again.",
  "service-not-allowed": "This browser doesn't allow speech recognition. Open Tabless in Chrome.",
  "audio-capture": "No microphone was found. Connect one and try again.",
  network: "Speech recognition needs a connection. Check yours and try again.",
};

/** Push-to-talk: listens between start() and stop(), then hands over the final words. */
export function useVoice(onText: (text: string) => void, onProblem: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [level, setLevel] = useState(0);
  const cb = useRef({ onText, onProblem });
  cb.current = { onText, onProblem };
  const session = useRef<{ rec: any; end: () => void; startedAt: number } | null>(null);

  const start = useCallback(() => {
    if (session.current) return;
    const Rec = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Rec) { cb.current.onProblem("This browser has no speech recognition. Open Tabless in Chrome."); return; }
    const rec = new Rec();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    let words = "", failed = false, closed = false, stream: MediaStream | null = null, raf = 0, audio: AudioContext | null = null;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      void audio?.close();
      if (session.current?.rec === rec) session.current = null;
      setListening(false); setLevel(0); setTranscript("");
    };
    rec.onresult = (e: any) => { words = [...e.results].map((r: any) => r[0].transcript).join("").trim(); setTranscript(words); };
    rec.onerror = (e: any) => { if (e.error === "no-speech" || e.error === "aborted") return; failed = true; cb.current.onProblem(ERRORS[e.error] ?? "Speech recognition stopped. Hold Space to try again."); };
    rec.onend = () => {
      const held = Date.now() - (session.current?.startedAt ?? 0);
      cleanup();
      if (words) cb.current.onText(words);
      else if (!failed && held > 700) cb.current.onProblem("I didn't hear anything. Hold Space while you speak.");
    };
    session.current = { rec, startedAt: Date.now(), end: () => { rec.stop(); setTimeout(() => { if (!closed) rec.abort(); }, 2500); } };
    setTranscript(""); setListening(true);
    try { rec.start(); } catch { cleanup(); return; }
    // The waveform is decoration: recognition works without it.
    navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => {
      stream = s;
      if (closed) { s.getTracks().forEach((t) => t.stop()); return; }
      audio = new AudioContext();
      const an = audio.createAnalyser();
      an.fftSize = 512;
      audio.createMediaStreamSource(s).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => { an.getByteTimeDomainData(buf); setLevel(Math.min(1, Math.sqrt(buf.reduce((n, v) => n + ((v - 128) / 128) ** 2, 0) / buf.length) * 5)); raf = requestAnimationFrame(loop); };
      loop();
    }).catch(() => {});
  }, []);
  const stop = useCallback(() => session.current?.end(), []);
  useEffect(() => () => session.current?.rec.abort(), []);
  return { listening, transcript, level, start, stop };
}
