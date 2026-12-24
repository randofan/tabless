import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";

export interface CommandBarProps {
  listening: boolean;
  transcript: string;
  level: number;
  onSubmit: (text: string) => void;
  onTalk: () => void;
  onRelease: () => void;
  /** Off in the design route, where several bars share a page. */
  keys?: boolean;
}
const SHAPE = [0.45, 0.8, 1, 0.65, 0.35];

export function CommandBar({ listening, transcript, level, onSubmit, onTalk, onRelease, keys = true }: CommandBarProps) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const cb = useRef({ onTalk, onRelease, text });
  cb.current = { onTalk, onRelease, text };

  useEffect(() => {
    if (!keys) return;
    let held = false;
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      // Space still types in a box with words in it, and still presses a focused control.
      const free = el === input.current ? cb.current.text === "" : !el || el === document.body;
      if (held) { e.preventDefault(); return; }
      if (!free || e.repeat) return;
      e.preventDefault(); held = true; cb.current.onTalk();
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space" && held) { e.preventDefault(); held = false; cb.current.onRelease(); } };
    const blur = () => { if (held) { held = false; cb.current.onRelease(); } };
    addEventListener("keydown", down); addEventListener("keyup", up); addEventListener("blur", blur);
    return () => { removeEventListener("keydown", down); removeEventListener("keyup", up); removeEventListener("blur", blur); };
  }, [keys]);
  useEffect(() => { if (keys && !listening) input.current?.focus({ preventScroll: true }); }, [keys, listening]);

  return (
    <form className={`bar paper${listening ? " listening" : ""}`} onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t) { onSubmit(t); setText(""); } }}>
      {listening ? (
        <>
          <span className="wave" aria-hidden="true">{SHAPE.map((s, i) => <i key={i} style={{ height: `${4 + 16 * Math.max(0.08, level) * s}px` }} />)}</span>
          <span className="transcript body" aria-live="polite"><span>{transcript || "Listening"}</span></span>
        </>
      ) : (
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask for anything, or hold Space to talk" aria-label="Ask or tell me what to do" autoComplete="off" />
      )}
      <button type="button" className="mic" aria-label={listening ? "Release to send" : "Hold to talk"}
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); onTalk(); }} onPointerUp={onRelease} onPointerCancel={onRelease}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); onTalk(); } }} onKeyUp={(e) => { if (e.key === "Enter") onRelease(); }}>
        <Mic strokeWidth={2} aria-hidden="true" />
      </button>
    </form>
  );
}
