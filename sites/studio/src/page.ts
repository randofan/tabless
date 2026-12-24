import { STUDIO_NAME } from "@tabless/fixtures";
import type { listClasses } from "./store.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The studio's own look: a third-party site, so deliberately not the Tabless design system. */
export function page({ classes }: ReturnType<typeof listClasses>) {
  const days = [...new Set(classes.map((c) => c.day))];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Timetable · ${STUDIO_NAME}</title>
<meta name="viewport" content="width=device-width">
<style>
body{margin:0;font-family:Georgia,serif;background:#f3ece4;color:#33261f}
header{background:#5b3a2e;color:#f8efe6;padding:28px 48px;display:flex;justify-content:space-between;align-items:center}
header b{font-size:30px;font-weight:400}header span{font:15px Arial,sans-serif}
main{padding:32px 48px;max-width:1080px}h1{font-size:38px;font-weight:400;margin:0 0 20px}
section{margin-bottom:20px}h2{font:bold 14px Arial,sans-serif;color:#8a4b32;margin:0 0 6px}
.row{display:flex;align-items:center;background:#fffaf5;padding:14px 18px;margin-bottom:4px;font:16px Arial,sans-serif}
.row b{width:110px}.row span{flex:1}.row i{font-style:normal;width:110px;text-align:right}
.full{color:#7d6f66}.mine{background:#e3ead9}
</style></head><body>
<header><b>${STUDIO_NAME}</b><span>Timetable</span></header>
<main><h1>This week's classes</h1>
${days.map((d) => `<section><h2>${d}</h2>${classes.filter((c) => c.day === d).map((c) => `<div class="row${c.booked ? " mine" : ""}"><b>${c.time}</b><span>${esc(c.name)} with ${esc(c.instructor)}</span><i>${c.price}</i><i class="${c.spotsLeft ? "" : "full"}">${c.booked ? "Booked" : c.spotsLeft ? `${c.spotsLeft} left` : "Full"}</i></div>`).join("")}</section>`).join("")}
</main><script src="/client.js"></script></body></html>`;
}
