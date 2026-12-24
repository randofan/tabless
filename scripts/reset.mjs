// Puts the demo back to its start: studio fixtures restored, dashboard rebuilt.
import { ports } from "./lib.mjs";
const post = async (port, path) => { const r = await fetch(`http://localhost:${port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); if (!r.ok) throw new Error(`${path} answered ${r.status}`); };
try {
  if (process.argv[2] === "open-spot") { await post(ports.studio, "/__open"); console.log("A spot is open. The line lands within about 20 seconds."); }
  else if (process.argv[2] === "fill-spot") { await post(ports.studio, "/__fill"); console.log("The spot is taken. Its card goes within about 20 seconds."); }
  else { const off = process.argv.includes("--no-models"); await post(ports.studio, "/__reset"); await post(ports.tables, "/__reset"); await post(ports.agent, `/__reset${off ? "?models=off" : ""}`); if (off) console.log("Models are off until the next plain reset."); console.log("Demo reset. A spot opens in the Thursday class in about 40 seconds."); }
} catch (e) { console.error(`Tabless isn't answering (${e.message}). Start it with npm run dev.`); process.exit(1); }
