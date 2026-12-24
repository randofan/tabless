import type { Question, SystemOneClient } from "@tabless/openrouter";
import { checkSpec, uses, type Block, type Row } from "@tabless/catalog";
import type { Spec } from "@tabless/contracts";

export type { Block, Button, Row } from "@tabless/catalog";
export interface Widget {
  /** Source and subject, such as "UPS · Headphones". */
  label: string;
  /** The answer. A model may write this and nothing else. */
  title: string;
  status?: { tone: "good" | "warning" | "critical"; word: string };
  /** A fixed layout, always shown. Leave it out and the blocks are made from the data. */
  blocks?: Block[];
  /** What the page said. With a fixed layout, one of these values can still go on top when it's what someone asked for. */
  data?: Data;
}
type Data = Record<string, unknown>;

const MIN_CONFIDENCE = 0.6;
const isRow = (v: unknown): v is Data => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const pick = (r: Data, keys: string[]) => keys.find((k) => str(r[k]));
/** "deliveredAt" → "Delivered at" */
const words = (key: string) => { const w = key.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase().trim(); return w.charAt(0).toUpperCase() + w.slice(1); };
const isImage = (key: string, v: string) => /image|photo|picture|thumbnail/i.test(key) && /^https:\/\//.test(v);
/** Values someone could ask for: short, and not an id or an address. */
const facts = (data: Data) => Object.entries(data).flatMap(([k, v]) => { const s = str(v); return s && s.length <= 80 && !/^https?:/.test(s) && !/^id$|Id$/.test(k) ? [{ key: k, label: words(k), value: s }] : []; });

function rowOf(r: Data, n: number): Row {
  const main = pick(r, ["name", "title", "label", "subject", "id"]), end = pick(r, ["price", "time", "date", "value"]), taken = [main, end, "id"];
  const detail = facts(r).filter((f) => !taken.includes(f.key)).slice(0, 3).map((f) => f.value).join(", ");
  return { id: str(r.id) ?? String(n), main: main ? str(r[main])! : "Untitled", ...(detail && { detail }), ...(end && { end: str(r[end])! }) };
}

/** Blocks for data nobody has laid out: pictures, then text, then lists, then the rest as details. */
export function fromData(data: Data): Block[] {
  const out: Block[] = [], details = facts(data);
  for (const [k, v] of Object.entries(data)) if (typeof v === "string" && isImage(k, v)) out.push({ type: "Image", src: v, alt: words(k) });
  for (const v of Object.values(data)) if (typeof v === "string" && v.trim().length > 80 && !/^https?:/.test(v)) out.push({ type: "Prose", parts: [{ text: v.trim() }] });
  for (const v of Object.values(data)) {
    if (!Array.isArray(v) || !v.length || !v.every(isRow)) continue;
    out.push(v.every((r) => str(r.time) && str(r.label))
      ? { type: "Timeline", events: v.slice(0, 12).map((r) => ({ label: str(r.label)!, time: str(r.time)!, place: str(r.place) })) }
      : { type: "Rows", rows: v.slice(0, 8).map(rowOf) });
  }
  if (details.length === 1 && !out.length) out.push({ type: "Stat", value: details[0]!.value, caption: details[0]!.label });
  else if (details.length) out.push({ type: "Facts", facts: details.slice(0, 8).map(({ label, value }) => ({ label, value })) });
  return out;
}

/** The layout when nobody's asked, Jev isn't connected, or it isn't sure. */
export function plain(w: Widget): Block[] {
  const blocks = w.blocks ?? fromData(w.data ?? {});
  if (!blocks.length) throw new Error("There is nothing in this data to show");
  return blocks;
}

const about = (b: Block) => {
  const inside = b.type === "Facts" ? b.facts.map((f) => f.label).join(", ") : b.type === "Rows" ? b.rows.slice(0, 4).map((r) => r.main).join(", ") : b.type === "Prose" ? b.parts.map((p) => ("text" in p ? p.text : p.chip)).join("").slice(0, 160) : "";
  return inside ? `${uses[b.type]} Here: ${inside}` : uses[b.type];
};

/** Jev picks what goes on top, and leaves out what isn't needed when the layout isn't fixed. It never writes a value. */
export async function arrange(w: Widget, request: string, systemOne: SystemOneClient): Promise<Block[]> {
  const blocks = plain(w), said = `${w.title} ${w.status?.word ?? ""}`.toLowerCase();
  const values = facts(w.data ?? {}).filter((f) => !said.includes(f.value.toLowerCase())).slice(0, 12);
  if (blocks.length + values.length < 2) return blocks;
  const questions: Record<string, Question> = {
    first: {
      type: "choice",
      instructions: "The headline is already shown. What should come right under it, to answer the request?",
      criteria: { ...Object.fromEntries(blocks.map((b, n) => [`b${n}`, about(b)])), ...Object.fromEntries(values.map((f, n) => [`v${n}`, `Only this value: ${f.label}, ${f.value}`])) },
    },
  };
  // A fixed layout stays whole: its source knows what the card needs.
  if (!w.blocks && blocks.length > 1) blocks.forEach((b, n) => { questions[`keep${n}`] = { type: "noul", instructions: `Does someone asking this need this part of the page? ${about(b)}`, criteria: { true: "It helps answer the request or act on it.", false: "They'd skip it." } }; });
  try {
    const a = await systemOne.ask({ state: { request, headline: w.title }, questions });
    const top = a.first!;
    if (top.confidence < MIN_CONFIDENCE) return blocks;
    const kept = blocks.filter((_, n) => { const k = a[`keep${n}`]; return !k || k.value === true || k.confidence < MIN_CONFIDENCE || top.value === `b${n}`; });
    const n = Number(String(top.value).slice(1)), value = String(top.value).startsWith("v") ? values[n] : undefined, block = value ? undefined : blocks[n];
    if (value) return [{ type: "Stat", value: value.value, caption: value.label }, ...kept];
    return block ? [block, ...kept.filter((b) => b !== block)] : blocks;
  } catch { return blocks; }
}

/** The card json-render draws. The first block is "body", the rest "body-1" and on. */
export function assemble(w: Widget, blocks: Block[] = plain(w)): Spec {
  const ids = blocks.map((_, n) => (n ? `body-${n}` : "body"));
  const spec: Spec = {
    root: "card",
    elements: {
      card: { type: "Card", props: { label: w.label, title: w.title, status: w.status ?? null }, children: ids },
      ...Object.fromEntries(blocks.map(({ type, ...props }, n) => [ids[n]!, { type, props }])),
    },
  };
  const problems = checkSpec(spec);
  if (problems.length) throw new Error(`The card is not valid: ${problems.join(", ")}`);
  return spec;
}

/** Jev is only asked when there's a request to answer. */
export async function compose(w: Widget, request: string | null, systemOne: SystemOneClient | null): Promise<Spec> {
  return assemble(w, request && systemOne ? await arrange(w, request, systemOne) : plain(w));
}
