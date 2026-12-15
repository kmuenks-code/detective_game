import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // UI tests pick jsdom per file (`// @vitest-environment jsdom`).
    include: ["tests/**/*.test.ts", "ui/**/*.test.tsx"],
    environment: "node",
    // UI tests take a few seconds each when every suite runs at once.
    testTimeout: 20000,
  },
});
