import { expose, linkWindowEvents, until } from "../runtime.ts";
import { readChapters } from "../youtube-watch.ts";
export function youtubeWatch() {
  const w = window as any;
  linkWindowEvents(w);
  const none = { type: "object", properties: {} };
  const player = () => until(() => w.ytInitialPlayerResponse, 15000, "The YouTube page didn't load");
  expose([
  { name: "get_chapters", description: "The video's title and chapters.", inputSchema: none,
    handler: async () => { const p = await player(); await until(() => w.ytInitialData, 5000, "The YouTube page didn't load"); return { title: p.videoDetails?.title ?? "", channel: p.videoDetails?.author ?? "", chapters: readChapters(w.ytInitialData, p), description: p.videoDetails?.shortDescription ?? "", duration: Number(p.videoDetails?.lengthSeconds) || null }; } },
]);
}
