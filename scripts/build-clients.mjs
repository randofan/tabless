// Bundles the scripts that run inside pages: site clients, and the one that adds tools to pages without any.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bundle = (entry, extra = {}) =>
  build({ entryPoints: [join(root, entry)], bundle: true, minify: true, format: "iife", target: "es2022", write: false, logLevel: "warning", ...extra }).then((r) => r.outputFiles[0].text);
/** Leaves unchanged files alone so wrangler doesn't reload for nothing. */
const put = (file, text) => { if (!existsSync(file) || readFileSync(file, "utf8") !== text) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); } };

export async function buildClients() {
  const [studio, tables, player, adapters] = await Promise.all(["sites/studio/src/client.ts", "sites/tables/src/client.ts", "sites/player/src/client.ts", "packages/adapters/src/page.ts"].map((f) => bundle(f)));
  put(join(root, "sites/studio/dist/client.js"), studio);
  put(join(root, "sites/tables/dist/client.js"), tables);
  put(join(root, "sites/player/dist/client.js"), player);
  cpSync(join(root, "sites/player/public/index.html"), join(root, "sites/player/dist/index.html"));
  // Text, so the browser service can hand it to Kitesurf as it is.
  put(join(root, "packages/adapters/dist/page.txt"), adapters);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await buildClients();
