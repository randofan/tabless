import type { Chapter } from "@tabless/adapters";

export interface Video { videoId: string; title: string; channel: string; description: string; chapters: Chapter[]; duration: number | null }
/** Which channel to follow, or one fixed video, and the ones to offer after it. */
export interface VideoSource { /** "channel/UC…" or "@name". */ channel: string; videoId: string | null; picks: { videoId: string; by: string }[] }

/** What someone might paste for a channel: a link, a name starting with @, or an ID. */
export function channelFrom(text: string): string | null {
  const t = text.trim().replace(/^(https?:\/\/)?((www|m)\.)?youtube\.com\//i, "");
  const id = /^(?:channel\/)?(UC[\w-]{22})(?:[/?#]|$)/.exec(t);
  if (id) return `channel/${id[1]}`;
  const name = /^@[\p{L}\p{N}._-]{2,60}(?=[/?#]|$)/u.exec(t);
  return name ? encodeURI(name[0]) : null;
}
