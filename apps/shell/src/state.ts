import type { CardState, Finished, InboxItem, PageState, Proposal, Setup, TaskState, ToShell, Trial } from "@tabless/contracts";

export interface ShellState {
  ready: boolean;
  cards: Record<string, CardState>;
  tasks: TaskState[];
  proposal: Proposal | null;
  inbox: InboxItem[];
  finished: Finished[];
  /** Lines being crossed out, with their cards if those are still showing. The agent has already let go of them. */
  leaving: Record<string, InboxItem & { at: number; stay: number }>;
  /** The card whose full-window view is open, and which of its things is showing. A playing video isn't here: the agent says when it plays. */
  view: { cardId: string; id: string | null } | null;
  setup: Setup | null;
  /** What the test panel can set off. */
  trials: Trial[];
  /** What the last search for a Notion page found. */
  pages: Extract<ToShell, { type: "notion.pages" }> | null;
  /** Where each opened paper can be shown, or null for the ones whose site refuses. */
  frames: Record<string, string | null>;
  notice: string | null;
  /** The card that last asked for attention, so the shell can bring it into view. */
  latest: string | null;
}
export const initial: ShellState = { ready: false, cards: {}, tasks: [], proposal: null, inbox: [], finished: [], leaving: {}, view: null, setup: null, trials: [], pages: null, frames: {}, notice: null, latest: null };

/** Long enough to read what a booking says, or just to see the line crossed out when the card is already gone. */
const STAY = { card: 3600, line: 1600 };
const without = <T,>(all: Record<string, T>, id: string) => { const { [id]: _, ...rest } = all; return rest; };

const editTask = (s: ShellState, taskId: string, f: (t: TaskState) => TaskState): ShellState => ({ ...s, tasks: s.tasks.map((t) => (t.taskId === taskId ? f(t) : t)) });

export function reduce(s: ShellState, m: ToShell | { type: "notice.close" } | { type: "gone"; cardId: string } | { type: "view"; view: ShellState["view"] }): ShellState {
  switch (m.type) {
    case "snapshot": return { ...s, ready: true, cards: Object.fromEntries(m.cards.map((c) => [c.cardId, c])), tasks: m.tasks, proposal: m.proposals.at(-1) ?? null, inbox: m.inbox, finished: m.finished, leaving: {}, setup: m.setup, trials: m.trials };
    case "setup": return { ...s, setup: m.setup };
    case "notion.pages": return { ...s, pages: m };
    case "paper.look": return { ...s, frames: { ...s.frames, [m.paperId]: m.read } };
    case "inbox": return { ...s, inbox: m.inbox, leaving: Object.fromEntries(Object.entries(s.leaving).filter(([id]) => !m.inbox.some((i) => i.cardId === id))) };
    case "finish": {
      const { cardId, at } = m.item, old = s.inbox.find((i) => i.cardId === cardId);
      const line = { ...m.item, done: old?.done ?? false, newAt: old?.newAt ?? null, choice: null, at, stay: s.cards[cardId] ? STAY.card : STAY.line };
      return { ...s, inbox: s.inbox.filter((i) => i !== old), finished: [m.item, ...s.finished], leaving: { ...s.leaving, [cardId]: line } };
    }
    case "gone": return s.leaving[m.cardId] ? { ...s, cards: without(s.cards, m.cardId), leaving: without(s.leaving, m.cardId) } : s;
    case "open": return { ...s, view: { cardId: m.cardId, id: null } };
    case "view": return { ...s, view: m.view };
    // A card that comes back while it was leaving stays.
    case "card.upsert": return { ...s, leaving: without(s.leaving, m.card.cardId), cards: { ...s.cards, [m.card.cardId]: m.card }, latest: m.quiet ? (s.latest === m.card.cardId ? null : s.latest) : m.card.cardId };
    case "card.pending": {
      const old = s.cards[m.cardId];
      return { ...s, leaving: without(s.leaving, m.cardId), cards: { ...s.cards, [m.cardId]: old ? { ...old, pending: m.label } : { cardId: m.cardId, colour: "gray", spec: null, pending: m.label, order: m.order } } };
    }
    case "card.settled": { const c = s.cards[m.cardId]; return c ? { ...s, cards: { ...s.cards, [m.cardId]: { ...c, pending: null } } } : s; }
    case "card.remove": return { ...s, cards: without(s.cards, m.cardId) };
    case "task.start": return { ...s, tasks: [...s.tasks.filter((t) => t.taskId !== m.task.taskId), m.task] };
    case "task.step": return editTask(s, m.step.taskId, (t) => ({ ...t, steps: [...t.steps, m.step] }));
    case "task.page": return editTask(s, m.taskId, (t) => {
      const old = t.pages.find((p) => p.pageId === m.page.pageId);
      const page: PageState = { ...m.page, frame: m.page.frame ?? old?.frame ?? null };
      return { ...t, pages: old ? t.pages.map((p) => (p === old ? page : p)) : [...t.pages, page] };
    });
    case "task.frame": return editTask(s, m.taskId, (t) => ({ ...t, pages: t.pages.map((p) => (p.pageId === m.pageId ? { ...p, frame: m.png } : p)) }));
    case "task.status": return editTask(s, m.taskId, (t) => ({ ...t, status: m.status }));
    case "proposal": return { ...s, proposal: m.proposal };
    case "proposal.closed": return s.proposal?.proposalId === m.proposalId ? { ...s, proposal: null } : s;
    case "notice": return { ...s, notice: m.text };
    case "notice.close": return { ...s, notice: null };
    default: return s;
  }
}
