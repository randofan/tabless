// Starts Kitesurf, every Worker and the shell. Ctrl+C stops all of them.
import { spawn } from "node:child_process";
import { copyFileSync, createWriteStream, existsSync, mkdirSync, watch } from "node:fs";
import { buildClients } from "./build-clients.mjs";
import { at, engine, env, ports, up, vars } from "./lib.mjs";

if (!existsSync(at("node_modules")) || !existsSync(engine)) { console.error("Run npm run setup first."); process.exit(1); }
if (!existsSync(at(".dev.vars"))) copyFileSync(at(".dev.vars.example"), at(".dev.vars"));
for (const [name, port] of Object.entries(ports)) if (await up(`http://localhost:${port}/`)) { console.error(`Port ${port} (${name}) is already in use. Is Tabless already running? Stop it, or change ports.json.`); process.exit(1); }

await buildClients();
mkdirSync(at(".logs"), { recursive: true });
// We close a page as soon as it has answered, often before it finishes loading. Kitesurf logs that as an error.
const CLOSED_EARLY = /awaitLoad: loadCompletion rejected/;
const kids = [];
let stopping = false;
function start(name, cmd, args, o = {}) {
  const log = createWriteStream(at(`.logs/${name}.log`));
  const p = spawn(cmd, args, { cwd: o.cwd ?? at(), env: { ...env, ...o.env, CI: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { log.write(d); if (/✘|\[ERROR\]|Uncaught/.test(String(d)) && !CLOSED_EARLY.test(String(d))) process.stdout.write(`[${name}] ${d}`); });
  p.on("exit", (code) => { if (!stopping) { console.error(`\n${name} stopped (code ${code}). See .logs/${name}.log`); stop(1); } });
  kids.push(p);
}
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const p of kids) try { process.kill(-p.pid, "SIGTERM"); } catch {}
  setTimeout(() => process.exit(code), 800);
}
process.on("SIGINT", () => stop()); process.on("SIGTERM", () => stop());

let inspector = 9330;
const worker = (name, port, configs, extra = []) => start(name, "wrangler", ["dev", ...configs.flatMap((c) => ["-c", c]), "--port", String(port), "--inspector-port", String(inspector++), "--show-interactive-dev-session=false", ...extra]);
start("kitesurf", "wrangler", ["dev", "--env", "local", "-c", "wrangler.jsonc", "-c", "test/fixtures-worker/wrangler.jsonc", "--port", String(ports.kitesurf), "--inspector-port", String(inspector++), "--show-interactive-dev-session=false"], { cwd: engine, env: { MINIFLARE_WORKERD_V8_FLAGS: "--no-flush-liftoff-code" } });
worker("studio", ports.studio, ["sites/studio/wrangler.jsonc"]);
worker("tables", ports.tables, ["sites/tables/wrangler.jsonc"]);
worker("carrier", ports.carrier, ["sites/carrier/wrangler.jsonc"]);
worker("player", ports.player, ["sites/player/wrangler.jsonc"]);
worker("agent", ports.agent, ["services/agent-svc/wrangler.jsonc", "services/browser-svc/wrangler.jsonc"], ["--env-file", at(".dev.vars")]);
start("shell", "vite", ["--config", "apps/shell/vite.config.ts"]);

let timer;
for (const dir of ["packages/adapters/src", "packages/webmcp/src", "sites/studio/src", "sites/tables/src", "sites/player/src", "sites/player/public"]) watch(at(dir), { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(() => buildClients().catch((e) => console.error(e.message)), 150); });

const checks = { kitesurf: `http://127.0.0.1:${ports.kitesurf}/health`, studio: `http://localhost:${ports.studio}/api/classes`, carrier: `http://localhost:${ports.carrier}/`, tables: `http://localhost:${ports.tables}/api/tables`, player: `http://localhost:${ports.player}/`, agent: `http://localhost:${ports.agent}/health`, shell: `http://localhost:${ports.shell}/` };
console.log("Starting Tabless");
await Promise.all(Object.entries(checks).map(async ([name, url]) => {
  for (let i = 0; i < 120 && !stopping; i++) { if (await up(url)) return console.log(`  ${name} is up`); await new Promise((r) => setTimeout(r, 500)); }
  if (!stopping) console.error(`  ${name} hasn't answered after a minute. See .logs/${name}.log`);
}));
if (!stopping) {
  await fetch(`http://localhost:${ports.agent}/warm`, { method: "POST" }).catch(() => {});
  const v = vars();
  console.log(`\nTabless is running: http://localhost:${ports.shell} (open it in Chrome)`);
  console.log(`  Planning model: ${v.OPENROUTER_API_KEY ? "on" : "uses OpenRouter if you signed in on the connections page"}`);
  console.log(`  Package: ${v.DEMO_TRACKING_NUMBER && v.CARRIER !== "mock" ? "real UPS page" : "mock carrier (Parcelway)"}`);
  console.log(`  Logs: .logs/   Stop: Ctrl+C`);
}
