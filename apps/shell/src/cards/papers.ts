export interface PaperRow { id: string; title: string; source: string; started: boolean }

/** How many papers the card ever shows. */
export const TOP = 3;
const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}.]+/gu, " ").trim().split(" ").filter(Boolean);
/** How well one typed word fits: a word in the title counts most, then the site. */
function fit(q: string, p: PaperRow) {
  const at = (text: string, whole: number) => {
    const all = words(text);
    return all.includes(q) ? whole : all.some((w) => w.startsWith(q)) ? whole * 0.8 : q.length > 2 && all.join(" ").includes(q) ? whole * 0.5 : 0;
  };
  return Math.max(at(p.title, 10), at(p.source, 2));
}
/** The best few matches. A paper with every word typed beats one with some, and ones you've started win ties. */
export function search<P extends PaperRow>(papers: P[], text: string): P[] {
  const q = words(text);
  if (!q.length) { const going = papers.filter((p) => p.started); return (going.length ? going : papers).slice(0, TOP); }
  const scored = papers.map((p, n) => { const f = q.map((w) => fit(w, p)); return { p, n, hits: f.filter(Boolean).length, sum: f.reduce((a, b) => a + b, 0) }; }).filter((x) => x.hits);
  const best = Math.max(0, ...scored.map((x) => x.hits));
  return scored.filter((x) => x.hits === best).sort((a, b) => b.sum - a.sum || Number(b.p.started) - Number(a.p.started) || a.n - b.n).slice(0, TOP).map((x) => x.p);
}
