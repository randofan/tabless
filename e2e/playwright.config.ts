import { defineConfig } from "@playwright/test";
// Runs against a running `npm run dev`, in your installed Chrome.
export default defineConfig({ testDir: ".", timeout: 150_000, workers: 1, use: { baseURL: "http://localhost:5173", channel: "chrome", viewport: { width: 1280, height: 800 }, launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } } });
