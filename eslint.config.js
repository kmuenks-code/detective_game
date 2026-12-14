// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const noMathRandom = {
  object: "Math",
  property: "random",
  message: "Use the seeded RNG (engine/rng) so runs stay deterministic.",
};

export default tseslint.config(
  { ignores: ["node_modules/**", "dist/**", "coverage/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },

  // engine/: pure, portable, deterministic. No DOM, React, Node built-ins or Math.random.
  {
    files: ["engine/**/*.ts"],
    rules: {
      "no-restricted-properties": ["error", noMathRandom],
      "no-restricted-globals": ["error", "window", "document", "process", "require"],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["react", "react-*", "react/*"], message: "engine/ must not import React." },
            { group: ["node:*", "fs", "path", "os", "crypto"], message: "engine/ must stay free of Node built-ins; do I/O in compiler/." },
            { group: ["**/ui/**", "**/compiler/**"], message: "engine/ must not depend on ui/ or compiler/." },
          ],
        },
      ],
    },
  },

  // compiler/: may use Node, but still no unseeded randomness.
  {
    files: ["compiler/**/*.ts"],
    rules: {
      "no-restricted-properties": ["error", noMathRandom],
    },
  },

  // ui/ (from milestone 4): may only see the engine through engine/public.ts,
  // which exports no hidden fields (relevance, derivedFrom, truth, counters, behavior rules).
  {
    files: ["ui/**/*.ts", "ui/**/*.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/engine/**", "!**/engine/public", "!**/engine/public.ts"],
              message: "ui/ may import only engine/public (no hidden-field leaks).",
            },
          ],
        },
      ],
    },
  },
);
