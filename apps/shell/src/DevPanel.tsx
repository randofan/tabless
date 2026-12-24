import { button, Leva, useControls } from "leva";
import type { Trial } from "@tabless/contracts";

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();

/** Buttons that set off notifications, at /?dev. Each source brings its own. Set a delay to have time to scroll away or open a paper first. */
export default function DevPanel({ trials, onTry }: { trials: Trial[]; onTry: (id: string) => void }) {
  const [, , get] = useControls(() => ({
    delay: { value: 0, min: 0, max: 10, step: 1, label: "Wait, seconds" },
    ...Object.fromEntries(trials.map(({ id, label }) => [label, button(() => { setTimeout(() => onTry(id), Number(get("delay")) * 1000); })])),
  }));
  return <div className="dev-panel"><Leva fill titleBar={{ title: "Set off a notification", filter: false }} hideCopyButton theme={{
    colors: { elevation1: token("surface-0"), elevation2: token("surface-1"), elevation3: token("surface-3"), accent1: token("surface-3"), accent2: token("surface-3"), accent3: token("line-strong"), highlight1: token("ink-muted"), highlight2: token("ink-muted"), highlight3: token("ink") },
    fonts: { mono: token("font-sans"), sans: token("font-sans") }, sizes: { rootWidth: token("side"), controlWidth: "120px" },
  }} /></div>;
}
