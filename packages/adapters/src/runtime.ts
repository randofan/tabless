// Registers an adapter's tools on the page. Kitesurf has WebMCP built in, so no polyfill is needed.
type Tool = { name: string; description: string; inputSchema: object; handler: (args: any) => unknown };
export function expose(tools: Tool[]) {
  const ctx = (document as any).modelContext;
  if (!ctx) return;
  for (const t of tools) {
    void ctx.registerTool({
      name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: true },
      execute: async (args: unknown) => {
        try { return { ok: true, result: await t.handler(args ?? {}) }; }
        catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
      },
    });
  }
}
export async function until<T>(read: () => T | null | undefined | false, ms: number, message: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = read();
    if (v) return v;
    if (Date.now() > end) throw new Error(message);
    await new Promise((r) => setTimeout(r, 250));
  }
}
/**
 * YouTube's Shadow DOM polyfill puts __shady_native_* aliases on EventTarget.prototype and expects window to
 * inherit them. In Kitesurf window doesn't inherit from EventTarget, so its first script threw. Adapters run
 * before the page's own scripts, so the aliases are in place in time.
 */
export function linkWindowEvents(w: any) {
  for (const name of ["addEventListener", "removeEventListener", "dispatchEvent"]) {
    const alias = `__shady_native_${name}`, own = w[name];
    if (alias in w || typeof own !== "function") continue;
    Object.defineProperty(w, alias, { configurable: true, writable: true, value(...args: unknown[]) { return own.apply(this ?? w, args); } });
  }
}
export const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
