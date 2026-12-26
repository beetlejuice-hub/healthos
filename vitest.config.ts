import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Tests run on the pure /lib code only, so they skip the Cloudflare and Tailwind plugins.
export default defineConfig({
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  // 20 s, not the default 5: the planted-effect tests run hundreds of fake people and time out on a busy Mac
  test: { include: ["src/**/*.test.ts", "worker/**/*.test.ts"], testTimeout: 20_000 },
});
