import { useState } from "react";
import { Check, X } from "lucide-react";
import type { TaskState } from "@tabless/contracts";

export function Steps({ task }: { task: TaskState }) {
  const running = task.status === "running";
  return (
    <ol className="steps small">
      {task.steps.map((s, i) => {
        const now = running && i === task.steps.length - 1;
        return (
          <li key={i} className={s.failed ? "failed" : now ? "now" : ""}>
            {s.failed ? <X strokeWidth={2} aria-label="Failed" /> : now ? <span className="live-dot" /> : <Check strokeWidth={2} aria-label="Done" />}
            <span>{s.label}{s.tool && <code className="tool">{s.tool}({s.args})</code>}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Tab({ task }: { task: TaskState }) {
  // Pulled out, its page and steps hang below it, or above when there's no room below.
  const [out, setOut] = useState<"down" | "up" | null>(null);
  const live = task.status === "running";
  const page = task.pages.at(-1);
  const site = page?.url.split("/")[0] ?? task.steps.at(-1)?.label ?? "Starting";
  const state = live ? "Working" : task.status === "failed" ? "Failed" : "Closed";
  const pull = (li: HTMLElement) => { const r = li.getBoundingClientRect(); setOut(r.top > innerHeight * 0.55 ? "up" : "down"); };
  return (
    <li className="tab" data-out={!!out} data-live={live} data-site={task.colour}
      onPointerEnter={(e) => { if (e.pointerType !== "touch") pull(e.currentTarget); }} onPointerLeave={(e) => { if (e.pointerType !== "touch") setOut(null); }}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) pull(e.currentTarget); }} onBlur={() => setOut(null)}
      onKeyDown={(e) => { if (e.key === "Escape" && out) { e.stopPropagation(); setOut(null); } }}>
      <button className="tab-row" aria-expanded={!!out} aria-label={`${task.request}, ${site}, ${state}`} onClick={(e) => pull(e.currentTarget.parentElement!)}>
        <span className="words"><span className="small clip request">{task.request}</span><span className="small clip">{site}{state !== "Closed" && `, ${state.toLowerCase()}`}</span></span>
        {live && <span className="live-dot" />}
      </button>
      {out && (
        <div className="peek" data-up={out === "up"}>
          {page?.frame && <div className="thumb"><img src={page.frame} alt={`${page.open ? "Live view" : "Last view"} of ${page.url}`} /></div>}
          <Steps task={task} />
        </div>
      )}
    </li>
  );
}

/** Every page Tabless opened, as short tab ends on the left edge. Point at one and that one pulls out. Nothing on the page moves. */
export function Side({ tasks }: { tasks: TaskState[] }) {
  const rows = tasks.filter((t) => t.pages.length > 0 || (t.status === "running" && t.steps.length > 0)).reverse();
  return <nav className="side" aria-label="Tabs"><ul>{rows.map((t) => <Tab key={t.taskId} task={t} />)}</ul></nav>;
}
