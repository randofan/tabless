import { existsSync, readFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const at = (...p) => join(root, ...p);
export const ports = JSON.parse(readFileSync(at("ports.json"), "utf8"));
export const engine = at("vendor/kitesurf/packages/engine");
/** pnpm and bazel come from .tools, so nothing is installed globally. */
export const env = { ...process.env, PATH: [at(".tools/node_modules/.bin"), at("node_modules/.bin"), process.env.PATH].join(delimiter), WRANGLER_SEND_METRICS: "false" };
export function vars() {
  if (!existsSync(at(".dev.vars"))) return {};
  return Object.fromEntries(readFileSync(at(".dev.vars"), "utf8").split("\n").map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^(["'])(.*)\1$/, "$2")]));
}
export const up = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
