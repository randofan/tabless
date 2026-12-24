export interface Chapter { title: string; seconds: number }

export const deep = (o: any, key: string, out: any[] = [], depth = 0): any[] => {
  if (!o || typeof o !== "object" || depth > 40) return out;
  for (const [k, v] of Object.entries(o)) { if (k === key) out.push(v); deep(v, key, out, depth + 1); }
  return out;
};
export const label = (t: any): string => t?.simpleText ?? t?.runs?.map((r: any) => r.text).join("") ?? "";

/** "0:00 Intro" lines in a description, the form creators write chapters in. */
export function chaptersFromDescription(d: string): Chapter[] {
  const out: Chapter[] = [];
  for (const line of d.split("\n")) {
    const m = line.match(/^\W*(?:(\d+):)?(\d{1,2}):(\d{2})\W+(.+?)\s*$/);
    if (m) out.push({ seconds: Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]), title: m[4]! });
  }
  return out.length >= 2 ? out : [];
}

export function readChapters(initialData: any, playerResponse: any): Chapter[] {
  const seen = new Set<number>();
  const marks = deep(initialData, "chapterRenderer").map((c) => ({ title: label(c.title), seconds: Math.floor((c.timeRangeStartMillis ?? 0) / 1000) }));
  const list = marks.length ? marks : chaptersFromDescription(playerResponse?.videoDetails?.shortDescription ?? "");
  return list.filter((c) => c.title && !seen.has(c.seconds) && seen.add(c.seconds)).sort((a, b) => a.seconds - b.seconds);
}
