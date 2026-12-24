import { registerTools, safely } from "@tabless/webmcp";
import { playerTools, type YT } from "./tools.ts";

declare global { interface Window { YT: any; onYouTubeIframeAPIReady: () => void } }

const post = (m: unknown) => parent !== window && parent.postMessage(m, SHELL);
// The shell passes its own origin; only a local one is accepted.
const asked = new URLSearchParams(location.search).get("shell") ?? "";
const SHELL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(asked) ? asked : location.origin;

const ready = new Promise<YT>((resolve) => {
  window.onYouTubeIframeAPIReady = () => {
    // YouTube turns captions on by itself in an embed, and puts them back if they go before the video plays.
    // Off once per video, so its CC button still works.
    let quieted = "";
    const quiet = () => {
      const id = player.getVideoData?.().video_id ?? "";
      if (id === quieted || player.getPlayerState?.() !== 1 || !player.getOptions?.().includes("captions")) return;
      quieted = id;
      player.unloadModule("captions");
    };
    const player = new window.YT.Player("player", {
      width: "100%", height: "100%",
      playerVars: { playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => resolve(player),
        onStateChange: quiet,
        onApiChange: quiet,
        onError: (e: { data: number }) => post({ type: "player.error", code: e.data }),
      },
    });
  };
  const s = document.createElement("script");
  s.src = "https://www.youtube.com/iframe_api";
  s.onerror = () => post({ type: "player.error", code: "offline" });
  document.head.appendChild(s);
});

const tools = playerTools(() => ready);
registerTools(tools);

// The shell can't reach into another origin's document, so calls cross as messages
// and run the page's own tools here. They run directly, not through document.modelContext:
// Chrome can refuse WebMCP in a frame from another origin while its trial lasts.
addEventListener("message", async (e) => {
  if (e.origin !== SHELL) return;
  if (e.data?.type === "player.hello") return void ready.then(() => post({ type: "player.ready" }));
  if (e.data?.type !== "webmcp.call") return;
  const { callId, tool, args } = e.data;
  const t = tools.find((x) => x.name === tool);
  const result = t ? await safely(t.handler, args) : { ok: false, error: `The player has no tool called ${tool}` };
  post({ type: "webmcp.result", callId, result });
});
