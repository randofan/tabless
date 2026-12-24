import type { ToolHost } from "@tabless/contracts";

/** Something a source checks in the background until it no longer matters. Never with a model. */
export interface Watch {
  source: string;
  id: string;
  nextAt: number;
  /** What it looked like last time, as far as the source cares. */
  before: string | null;
}
export interface Look { url: string; tool: string; args: Record<string, unknown> }

/** One quiet look: opens the page, reads one tool, and closes the page again. */
export async function look<T>(host: ToolHost, taskId: string, { url, tool, args }: Look): Promise<T> {
  try {
    const { pageId } = await host.openPage({ taskId, url });
    const r = await host.callTool({ pageId, tool, args });
    if (!r.ok) throw new Error(r.error);
    return r.result as T;
  } finally { await host.closeTask({ taskId }); }
}
