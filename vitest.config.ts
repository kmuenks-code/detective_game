import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // UI tests pick jsdom per file (`// @vitest-environment jsdom`).
    include: ["tests/**/*.test.ts", "ui/**/*.test.tsx"],
    environment: "node",
  },
});
