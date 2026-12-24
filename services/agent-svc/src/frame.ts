// Whether a paper can be shown beside its notes. Many sites won't be shown inside another page.
/** The same paper at addresses that open in place, best first. */
export function readable(url: string): string[] {
  const u = new URL(url);
  const arxiv = /^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?$/.exec(u.pathname);
  if (u.hostname.replace(/^www\./, "") === "arxiv.org" && arxiv) return [`https://arxiv.org/html/${arxiv[1]}`, `https://arxiv.org/pdf/${arxiv[1]}`];
  // GitHub won't show a PDF in place, but its files are also on this mirror.
  const git = /^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+\.pdf)$/i.exec(u.pathname);
  if (u.hostname === "github.com" && git) return [`https://cdn.jsdelivr.net/gh/${git[1]}/${git[2]}@${git[3]}/${git[4]}`];
  return [url];
}
/** Only public sites are asked: never this computer or the network it's on. */
const isPublic = (u: URL) => /^https?:$/.test(u.protocol) && /\.[a-z][a-z0-9-]+$/i.test(u.hostname) && !/\.(local|localhost|internal|lan|home|arpa|test)$/i.test(u.hostname);

/** The address to show, or null if the site won't allow it. */
export async function frameFor(url: string, f: typeof fetch): Promise<string | null> {
  if (!URL.canParse(url)) return null;
  for (const u of readable(url)) { const shown = await ask(u, f); if (shown) return shown; }
  return null;
}
async function ask(url: string, f: typeof fetch): Promise<string | null> {
  try {
    let to = new URL(url);
    for (let hops = 0; hops < 6; hops++) {
      if (!isPublic(to)) return null;
      const r = await f(to.href, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { accept: "text/html,application/pdf" } });
      void r.body?.cancel();
      const next = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (next) { to = new URL(next, to); continue; }
      const only = /frame-ancestors([^;]*)/i.exec(r.headers.get("content-security-policy") ?? "")?.[1];
      const open = only === undefined ? !r.headers.get("x-frame-options") : /(^|\s)(\*|http:)(\s|$)/.test(only);
      return r.ok && open && !/attachment/i.test(r.headers.get("content-disposition") ?? "") ? to.href : null;
    }
  } catch { /* no answer */ }
  return null;
}
