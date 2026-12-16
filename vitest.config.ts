import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // UI tests pick jsdom per file (`// @vitest-environment jsdom`).
    include: ["tests/**/*.test.ts", "ui/**/*.test.tsx"],
    environment: "node",
    // UI tests, and baking a whole case, take several seconds each when every suite runs at once, and longer in CI.
    testTimeout: 60000,
  },
});
