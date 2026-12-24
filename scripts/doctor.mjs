// Says what's set up and what isn't, without printing any key.
import { existsSync } from "node:fs";
import { at, engine, ports, up, vars } from "./lib.mjs";
const v = vars(), line = (ok, text) => console.log(`${ok ? "ok " : "-- "} ${text}`);
line(Number(process.versions.node.split(".")[0]) >= 22, `Node ${process.versions.node}`);
line(existsSync(at("node_modules")), "Dependencies installed");
line(existsSync(engine), "Kitesurf fetched");
line(existsSync(at(".dev.vars")), ".dev.vars exists");
if (v.OPENROUTER_API_KEY) {
  try {
    const r = await fetch("https://openrouter.ai/api/v1/key", { headers: { authorization: `Bearer ${v.OPENROUTER_API_KEY}` } });
    line(r.ok, r.ok ? "OpenRouter key works" : `OpenRouter refused the key (${r.status})`);
  } catch { line(false, "OpenRouter couldn't be reached"); }
} else line(true, "No OpenRouter key in .dev.vars: sign in on the connections page instead");
line(true, v.DEMO_TRACKING_NUMBER && v.CARRIER !== "mock" ? "Package: real UPS page" : "Package: mock carrier, Parcelway (optional)");
for (const [name, port] of Object.entries(ports)) line(await up(`http://localhost:${port}/`), `${name} on port ${port}`);
