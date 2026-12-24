import type { ToolResult } from "@tabless/contracts";

/** Runs WebMCP tools inside the visible player page, which lives on its own origin. */
export class PlayerHost {
  private frame: HTMLIFrameElement | null = null;
  private waiting: (() => void)[] = [];
  private calls = new Map<string, (r: ToolResult) => void>();
  constructor(readonly origin: string, private onError: (text: string) => void = () => {}) {}

  attach(frame: HTMLIFrameElement | null) { this.frame = frame; }

  receive = (e: MessageEvent) => {
    if (e.origin !== this.origin || !this.frame || e.source !== this.frame.contentWindow) return;
    if (e.data?.type === "player.ready") { this.waiting.splice(0).forEach((f) => f()); }
    if (e.data?.type === "webmcp.result") { this.calls.get(e.data.callId)?.(e.data.result); this.calls.delete(e.data.callId); }
    if (e.data?.type === "player.error") this.onError([101, 150].includes(e.data.code) ? "This video's owner doesn't allow it to play outside YouTube." : e.data.code === "offline" ? "YouTube's player didn't load. Check your connection." : "YouTube couldn't play this video. Try another one.");
  };

  async call(tool: string, args: Record<string, unknown>, timeoutMs = 18_000): Promise<ToolResult> {
    const end = Date.now() + timeoutMs;
    // "play" can arrive just before React has mounted the player.
    const grace = Date.now() + 1500;
    while (!this.frame && Date.now() < grace) await new Promise((r) => setTimeout(r, 30));
    if (!this.frame) return { ok: false, error: "No video is playing" };
    if (!(await this.ready(end))) return { ok: false, error: "The player didn't load" };
    const callId = crypto.randomUUID();
    const result = this.within(new Promise<ToolResult>((r) => this.calls.set(callId, r)), end);
    this.frame?.contentWindow?.postMessage({ type: "webmcp.call", callId, tool, args }, this.origin);
    return (await result) ?? { ok: false, error: "The player didn't answer" };
  }
  /** Asks every time: the frame may have loaded, reloaded or been replaced since the last call. */
  private async ready(end: number) {
    const hello = () => this.frame?.contentWindow?.postMessage({ type: "player.hello" }, this.origin);
    const heard = this.within(new Promise<true>((r) => this.waiting.push(() => r(true))), end);
    hello();
    const again = setInterval(hello, 250);
    try { return await heard; } finally { clearInterval(again); }
  }
  private within<T>(p: Promise<T>, end: number): Promise<T | null> { return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, end - Date.now())))]); }
}
