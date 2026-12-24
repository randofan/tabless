// One-time setup: dependencies, Kitesurf at a fixed commit, and an empty .dev.vars.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { at, env, engine } from "./lib.mjs";

const COMMIT = "8ff319c88fac563716dd1acfcff75d340fb8e750";
const run = (cmd, args, cwd = at()) => {
  console.log(`\n> ${cmd} ${args.join(" ")}`);
  if (spawnSync(cmd, args, { cwd, env, stdio: "inherit" }).status !== 0) { console.error(`\nSetup stopped: "${cmd} ${args[0]}" failed.`); process.exit(1); }
};
const major = Number(process.versions.node.split(".")[0]);
if (major < 22) { console.error("Tabless needs Node 22 or newer."); process.exit(1); }

if (!existsSync(at(".tools/node_modules/.bin/pnpm"))) run("npm", ["install", "--no-fund", "--no-audit"], at(".tools"));
run("pnpm", ["install"]);
// Unmodified: to update, change COMMIT and run this again.
const kitesurf = at("vendor/kitesurf");
if (!existsSync(at("vendor/kitesurf/package.json"))) run("git", ["clone", "https://github.com/cloudflare/kitesurf", kitesurf]);
if (spawnSync("git", ["rev-parse", "HEAD"], { cwd: kitesurf, encoding: "utf8" }).stdout.trim() !== COMMIT) {
  run("git", ["fetch", "origin", COMMIT], kitesurf);
  run("git", ["checkout", "--detach", COMMIT], kitesurf);
}
run("node", ["scripts/build-clients.mjs"]);
run("pnpm", ["install", "--frozen-lockfile"], at("vendor/kitesurf"));
console.log("\nBuilding Kitesurf. The first build compiles Rust and can take a while; later ones are cached.");
run("bazel", ["run", "--jobs=5", "//packages/engine:dev_build"], at("vendor/kitesurf"));
if (!existsSync(at(".dev.vars"))) copyFileSync(at(".dev.vars.example"), at(".dev.vars"));
console.log("\nReady. Run: npm run dev");
