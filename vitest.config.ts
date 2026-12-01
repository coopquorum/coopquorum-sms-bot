import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    // A fresh database (test/db.ts) takes several seconds to start on slow machines.
    hookTimeout: 60_000,
  },
});
