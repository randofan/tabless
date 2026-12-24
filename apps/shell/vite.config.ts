import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import ports from "../../ports.json" with { type: "json" };

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  define: { __PORTS__: JSON.stringify(ports) },
  server: { host: "localhost", port: ports.shell, strictPort: true },
});
