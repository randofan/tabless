import { expose, linkWindowEvents, until } from "../runtime.ts";
import { readChannelVideos } from "../youtube-channel.ts";
export function youtubeChannel() {
  const w = window as any;
  linkWindowEvents(w);
  expose([
  { name: "list_videos", description: "The channel's videos, newest first.", inputSchema: { type: "object", properties: {} },
    handler: async () => {
      const found = readChannelVideos(await until(() => w.ytInitialData, 15000, "The YouTube page didn't load"));
      if (!found.videos.length) throw new Error("This channel's page lists no videos");
      return found;
    } },
]);
}
