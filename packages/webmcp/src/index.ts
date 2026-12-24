// Thin wrapper over document.modelContext, with the polyfill where the browser has none.
import { installWebMCP } from "@mcp-b/webmcp-polyfill";

export type Handler = (args: any) => unknown;
export interface ToolDef {
  name: string;
  description: string;
  inputSchema: object;
  readOnly?: boolean;
  consequential?: boolean;
  handler: Handler;
}

/** Tools return errors instead of throwing: a throw reaches the agent without its message. */
export async function safely(handler: Handler, args: unknown) {
  try {
    return { ok: true as const, result: await handler(args ?? {}) };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

export function registerTools(tools: ToolDef[]) {
  installWebMCP();
  const ctx = (document as any).modelContext;
  if (!ctx) throw new Error("WebMCP is not available in this browser");
  for (const t of tools) {
    // Native registration returns a promise, and refuses in frames without the "tools" permission.
    void Promise.resolve(ctx.registerTool({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      annotations: { readOnlyHint: !!t.readOnly, consequentialHint: !!t.consequential },
      execute: (args: unknown) => safely(t.handler, args),
    })).catch((e: unknown) => console.warn(`WebMCP refused ${t.name}: ${e instanceof Error ? e.message : e}`));
  }
}
