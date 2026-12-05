import react from "@vitejs/plugin-react";
import { readFileSync, writeFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

// The service worker file must change on every build, or browsers never notice a new version
// (and the "Update" prompt never appears). The build time is written into its VERSION line.
const stampServiceWorker = () => ({
  name: "stamp-service-worker",
  apply: "build",
  closeBundle() {
    const file = "dist/sw.js";
    const text = readFileSync(file, "utf8");
    writeFileSync(
      file,
      text.replace('const VERSION = "v1";', `const VERSION = "${Date.now()}";`),
    );
  },
});
export default defineConfig({
  plugins: [react(), stampServiceWorker()],
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:4000" },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.js"],
    globals: false,
  },
});
