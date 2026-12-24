import type { ToAgent } from "@tabless/contracts";
import { SAMPLE_PAPERS } from "@tabless/fixtures";
import type { Paper } from "../notion.ts";
import { args, hostOf, reason, type Host, type Source } from "../source.ts";

const PAPER = "paper", FRESH = 5 * 60_000;

/** Your reading list in Notion, or samples until there is one. Titles and notes never go to a model or a log. */
export function papers(h: Host) {
  let listed = 0;
  const saving = new Set<string>();
  const shown = () => { const b = h.card(PAPER)?.spec?.elements.body; return b?.type === "Papers" ? (b.props.papers as Paper[]) : null; };

  async function read(): Promise<Paper[]> {
    const { reading, setup } = h.deps;
    if (!reading) return SAMPLE_PAPERS.map((p) => ({ ...p, id: p.url, started: false }));
    try {
      const all = await reading.list();
      listed = h.deps.now();
      h.setup({ notion: { ...setup.notion, papers: all.length } });
      h.trouble("notion", all.length ? null : "No papers on that page yet. Put each under a heading, with its link on the next line");
      return all;
    } catch (e) { h.trouble("notion", reason(e)); throw e; }
  }
  async function card() {
    let all: Paper[];
    try { all = await read(); }
    // An older list is better than none.
    catch (e) { return shown() ? h.settle(PAPER) : h.failed(PAPER, "", e); }
    const { reading, setup } = h.deps;
    if (!all.length) return h.say(PAPER, "", "No papers yet", `Put each paper under a heading on “${setup.notion.page?.title}”, with its link on the next line.`);
    const list = all.map((p) => ({ id: p.id, title: p.title, url: p.url, started: p.started, source: hostOf(p.url) }));
    if (!h.card(PAPER)?.pending && JSON.stringify(shown()) === JSON.stringify(list)) return;
    const started = list.filter((p) => p.started), rest = (started.length || list.length) - 1;
    const title = !reading ? "A few papers to start with" : started.length ? "Pick up where you left off" : "Something to read";
    const detail = !reading ? "Samples, until you connect Notion" : `${(started[0] ?? list[0]!).title}${rest ? `, or one of ${rest} ${rest === 1 ? "other" : "others"} ${started.length ? "you've started" : "on your list"}` : ""}`;
    await h.note({ cardId: PAPER, text: "Time to read a paper", detail });
    // No request goes along, so Jev never sees a title.
    await h.show(PAPER, { title, blocks: [{ type: "Papers", papers: list }] });
  }
  /** Only a press of Save to Notion gets here. No tool or model can. */
  async function save(m: Extract<ToAgent, { type: "notes.save" }>) {
    const { paperId } = m, { reading, store } = h.deps;
    const tell = (pointIds: string[], said: string) => h.send({ type: "notes.saved", paperId, pointIds, said });
    if (!reading) return tell([], "Not connected to Notion yet");
    if (saving.has(paperId)) return;
    saving.add(paperId);
    try {
      const all = (await store.get<Record<string, string[]>>("saved")) ?? {}, old = all[paperId];
      // Ones Notion already has, if the answer to an earlier save got lost.
      const points = m.points.filter((p) => !old?.includes(p.id));
      if (!points.length) return tell(m.points.map((p) => p.id), "Saved to Notion");
      const r = await reading.save({ title: m.title, url: m.url, points: points.map((p) => p.text) });
      const now = (await store.get<typeof all>("saved")) ?? {};
      await store.put("saved", { ...now, [paperId]: [...(old ?? []), ...points.map((p) => p.id)] });
      tell(m.points.map((p) => p.id), r.added === "entry" ? "Saved to Notion as a new entry" : `Saved to Notion under “${r.under}”`);
    } catch (e) { tell([], reason(e)); }
    finally { saving.delete(paperId); }
  }

  return {
    id: "papers", name: "Papers", colour: "sage", can: "open a paper you're reading",
    tools: [{
      name: "open_paper", description: "Open the research paper the person is reading, beside their notes.", parameters: args(),
      rule: (t) => (/\b(papers?|arxiv|take notes)\b/i.test(t) ? {} : null),
      async run() {
        if (!shown()) await card();
        h.send({ type: "open", cardId: PAPER });
        return { data: { opened: true }, done: true };
      },
    }],
    start() { h.pending(PAPER, "Reading your list"); return card(); },
    opened: () => refresh(),
    on: {
      // Only papers on the card are looked up, never an address sent from the page.
      "paper.look": async ({ paperId }) => {
        const paper = shown()?.find((p) => p.id === paperId);
        h.send({ type: "paper.look", paperId, read: paper ? await h.deps.frame(paper.url) : null });
      },
      "notes.save": save,
    },
    refresh,
  } satisfies Source & Record<string, unknown>;

  /** Reads the list again, unless that was just done or the card has been put away. */
  async function refresh(now = false) {
    if (now || (h.card(PAPER) && (!h.deps.reading || h.deps.now() - listed > FRESH))) await card();
  }
}
