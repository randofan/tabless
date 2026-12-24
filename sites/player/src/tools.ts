import type { ToolDef } from "@tabless/webmcp";

export interface YT {
  loadVideoById(o: { videoId: string; startSeconds: number }): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getVideoData?(): { video_id?: string; title?: string };
}

const secs = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error("Give the time in seconds");
  return n;
};

export function playerTools(player: () => Promise<YT>): ToolDef[] {
  const none = { type: "object", properties: {} };
  return [
    { name: "play", description: "Play a video, optionally from a time.", inputSchema: { type: "object", properties: { videoId: { type: "string" }, at: { type: "number" } }, required: ["videoId"] },
      handler: async ({ videoId, at }) => {
        if (!/^[\w-]{11}$/.test(String(videoId))) throw new Error("That isn't a YouTube video id");
        const start = secs(at ?? 0);
        (await player()).loadVideoById({ videoId, startSeconds: start });
        return { videoId, at: start };
      } },
    { name: "seek", description: "Jump to a time in seconds.", inputSchema: { type: "object", properties: { seconds: { type: "number" } }, required: ["seconds"] },
      handler: async ({ seconds }) => { const p = await player(); p.seekTo(secs(seconds), true); p.playVideo(); return { at: secs(seconds) }; } },
    { name: "pause", description: "Pause the video.", inputSchema: none, handler: async () => { (await player()).pauseVideo(); return { paused: true }; } },
    { name: "resume", description: "Resume the video.", inputSchema: none, handler: async () => { (await player()).playVideo(); return { playing: true }; } },
    { name: "now", description: "The current time and state.", readOnly: true, inputSchema: none,
      handler: async () => { const p = await player(); return { seconds: Math.floor(p.getCurrentTime()), duration: Math.floor(p.getDuration()), playing: p.getPlayerState() === 1, videoId: p.getVideoData?.().video_id ?? null }; } },
  ];
}
