import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // "server-only" throws outside a React Server environment; it is a no-op in unit tests.
      "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    env: {
      DATABASE_URL: "postgresql://unused@localhost/unused",
      SESSION_SECRET: "test-session-secret-that-is-long-enough-1234567890",
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    },
  },
});
