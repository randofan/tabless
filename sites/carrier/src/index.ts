import { CARRIER_NAME, mockParcel } from "@tabless/fixtures";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const shell = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Track a parcel · ${CARRIER_NAME}</title>
<style>body{margin:0;font-family:Arial,sans-serif;background:#eef2f6;color:#14263a}header{background:#14304f;color:#fff;padding:24px 48px;font-size:26px;font-weight:bold}
main{padding:36px 48px;max-width:900px}h1{font-size:36px;margin:4px 0 8px}.num{color:#4c6177;font-size:16px}.status{background:#fff;padding:24px 28px;margin-top:20px}
.status b{font-size:28px;color:#17613c;display:block;margin-bottom:6px}.scan{display:flex;background:#fff;margin-top:4px;padding:14px 28px;font-size:16px}.scan time{width:220px;color:#4c6177}.scan span{flex:1}</style></head>
<body><header>${CARRIER_NAME}</header><main>${body}</main></body></html>`;

/** Has no WebMCP on purpose: its tool comes from an injected adapter, like UPS. */
export default {
  async fetch(req): Promise<Response> {
    const number = new URL(req.url).searchParams.get("number") ?? "";
    const p = mockParcel;
    const body = number !== p.number
      ? `<h1>Track a parcel</h1><p data-error>We couldn't find that tracking number.</p>`
      : `<div class="num">Tracking number ${esc(p.number)}</div><h1>Your parcel</h1><div class="status" data-status="${p.status}"><b>${p.status}</b><span data-when>${p.deliveredAt}</span> · <span data-where>${p.location}</span></div>
<h2>Scan history</h2>${p.events.map((e) => `<div class="scan"><time>${e.time}</time><span class="what">${e.label}</span><em>${e.place}</em></div>`).join("")}`;
    return new Response(shell(body), { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'self'; style-src 'unsafe-inline'" } });
  },
} satisfies ExportedHandler;
