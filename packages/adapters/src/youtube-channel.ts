import { deep, label } from "./youtube-watch.ts";

export interface ChannelVideos { channel: string; videos: { videoId: string; title: string; duration: number | null }[] }

const seconds = (t: unknown) => (typeof t === "string" && /^\d+(:\d\d)+$/.test(t) ? t.split(":").reduce((n, x) => n * 60 + Number(x), 0) : null);
/** A channel's Videos tab. YouTube keeps Shorts on their own tab, so these are full-length. */
export function readChannelVideos(initialData: any): ChannelVideos {
  const seen = new Set<string>();
  const videos = [
    ...deep(initialData, "lockupViewModel").filter((v) => v.contentType === undefined || v.contentType === "LOCKUP_CONTENT_TYPE_VIDEO").map((v) => ({ videoId: v.contentId, title: v.metadata?.lockupMetadataViewModel?.title?.content, duration: deep(v, "thumbnailBadgeViewModel").map((b) => seconds(b.text)).find((n) => n !== null) ?? null })),
    ...deep(initialData, "videoRenderer").map((v) => ({ videoId: v.videoId, title: label(v.title), duration: seconds(label(v.lengthText)) })),
  ].filter((v) => /^[\w-]{11}$/.test(v.videoId ?? "") && v.title && !seen.has(v.videoId) && seen.add(v.videoId)).slice(0, 15);
  return { channel: initialData?.metadata?.channelMetadataRenderer?.title ?? "", videos };
}
