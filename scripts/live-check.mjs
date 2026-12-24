// The milestone 1 spike, repeatable: checks the running Kitesurf against real pages.
// Usage: npm run test:live            local pages and YouTube
//        npm run test:live -- ups     also one UPS lookup with your tracking number
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { at, ports, vars } from "./lib.mjs";
const { connect } = await import(createRequire(at("services/browser-svc/package.json")).resolve("puppeteer-core"));

const adapters = readFileSync(at("packages/adapters/dist/page.txt"), "utf8");

mkdirSync(at(".logs"), { recursive: true });
async function probe(name, url, calls) {
  const t0 = Date.now(), out = [];
  const browser = await connect({ browserWSEndpoint: `ws://127.0.0.1:${ports.kitesurf}/devtools/browser`, defaultViewport: { width: 1280, height: 800 } });
  try {
    const page = await browser.newPage(), cdp = await page.createCDPSession(), tools = new Map(), results = new Map();
    cdp.on("WebMCP.toolsAdded", (e) => e.tools.forEach((t) => tools.set(t.name, t)));
    cdp.on("WebMCP.toolResponded", (e) => results.set(e.invocationId, e));
    await cdp.send("WebMCP.enable");
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: adapters });
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    out.push(`loaded ${res?.status()} in ${Date.now() - t0}ms`);
    for (let i = 0; i < 40 && !tools.size; i++) await new Promise((r) => setTimeout(r, 100));
    out.push(`tools: ${[...tools.keys()].join(", ") || "none"}`);
    for (const [tool, input] of calls) {
      const t = tools.get(tool);
      if (!t) { out.push(`${tool}: missing`); continue; }
      const { invocationId } = await cdp.send("WebMCP.invokeTool", { frameId: t.frameId, toolName: tool, input });
      for (let i = 0; i < 300 && !results.has(invocationId); i++) await new Promise((r) => setTimeout(r, 100));
      const r = results.get(invocationId);
      out.push(`${tool}: ${r ? JSON.stringify(r.output ?? r.errorText).slice(0, 260) : "no answer in 30s"}`);
    }
    const t1 = Date.now();
    writeFileSync(at(`.logs/${name}.jpg`), await page.screenshot({ type: "jpeg", quality: 60 }));
    out.push(`screenshot in ${Date.now() - t1}ms: .logs/${name}.jpg`);
  } catch (e) { out.push(`FAILED: ${e.message}`); }
  finally { await browser.disconnect(); }
  console.log(`\n${name}\n  ${out.join("\n  ")}`);
}
const v = vars();
await probe("studio", `http://localhost:${ports.studio}/`, [["list_classes", { day: "Thursday" }]]);
await probe("tables", `http://localhost:${ports.tables}/`, [["find_tables", { day: "Friday", people: 2 }]]);
await probe("carrier", `http://localhost:${ports.carrier}/track?number=PW48210077315`, [["track_package", { number: "x" }]]);
await probe("youtube", `https://www.youtube.com/watch?v=${v.DEMO_VIDEO_ID || "FKPw0JcmFrE"}`, [["get_chapters", {}]]);
await probe("youtube-channel", "https://www.youtube.com/@mkbhd/videos", [["list_videos", {}]]);
if (process.argv.includes("ups")) await probe("ups", `https://www.ups.com/track?loc=en_US${v.DEMO_TRACKING_NUMBER ? `&tracknum=${encodeURIComponent(v.DEMO_TRACKING_NUMBER)}&requester=ST/trackdetails` : ""}`, v.DEMO_TRACKING_NUMBER ? [["track_package", { number: v.DEMO_TRACKING_NUMBER }]] : []);
