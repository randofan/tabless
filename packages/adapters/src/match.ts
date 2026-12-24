export type AdapterName = "ups" | "youtube-watch" | "youtube-channel" | "carrier";

/** Which adapter an address gets. It's asked in the page, so a redirect gets the tools of where it ended up. */
export function adapterFor({ host, pathname }: { host: string; pathname: string }, carrierHost: string): AdapterName | null {
  const on = (h: string, ...paths: string[]) => host === h && paths.some((p) => pathname.startsWith(p));
  if (on("www.ups.com", "/track")) return "ups";
  if (on("www.youtube.com", "/watch")) return "youtube-watch";
  if (on("www.youtube.com", "/channel/", "/@")) return "youtube-channel";
  if (on(carrierHost, "/track")) return "carrier";
  return null;
}
