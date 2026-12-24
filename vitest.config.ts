import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  define: { __PORTS__: JSON.stringify({ shell: 5173, agent: 8790, studio: 8791, player: 8792, carrier: 8793, kitesurf: 8787 }) },
  test: { include: ["tests/**/*.test.{ts,tsx}"], environment: "node" },
});
