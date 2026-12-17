// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const noMathRandom = {
  object: "Math",
  property: "random",
  message: "Use the seeded RNG (engine/rng) so runs stay deterministic.",
};

/**
 * Bake paths must give bit-identical results on every platform (Node, Tauri's webview, browsers).
 * ECMAScript doesn't require Math's transcendental functions to be correctly rounded, so they may
 * differ in the last bit between engines. Stick to + − × ÷, comparisons, floor/ceil/round/abs.
 */
const noTranscendental = ["log", "log2", "log10", "log1p", "exp", "expm1", "pow", "sqrt", "cbrt", "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sinh", "cosh", "tanh", "hypot"].map(
  (property) => ({
    object: "Math",
    property,
    message: "Not allowed in bake paths: results may differ between JS engines. Use + − × ÷ only.",
  }),
);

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

  // Bake paths: no transcendental Math either (cross-platform determinism).
  {
    files: ["engine/bake/**/*.ts", "engine/generators/**/*.ts", "engine/model/calendar.ts", "engine/rng/**/*.ts"],
    rules: {
      "no-restricted-properties": ["error", noMathRandom, ...noTranscendental],
      "no-restricted-syntax": ["error", { selector: "BinaryExpression[operator='**']", message: "No ** in bake paths (cross-platform determinism)." }],
    },
  },

  // engine/query/: reads only player-visible data (DESIGN §6.5, §10 "no leaks"). It may import the
  // evidence view, the query model, ids, time and the subsystem type declarations, nothing that
  // reaches hidden provenance, the event log, truth or the runtime.
  {
    files: ["engine/query/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["react", "react-*", "react/*"], message: "engine/ must not import React." },
            { group: ["node:*", "fs", "path", "os", "crypto"], message: "engine/ must stay free of Node built-ins; do I/O in compiler/." },
            { group: ["**/ui/**", "**/compiler/**"], message: "engine/ must not depend on ui/ or compiler/." },
            {
              group: ["../*", "!../model", "!../subsystems"],
              message: "engine/query may read only player-visible data: model/evidence (EvidenceView), model/query, model/ids, model/time and subsystems/types.",
            },
            {
              group: ["../model/*", "!../model/evidence", "!../model/query", "!../model/ids", "!../model/time", "!../model/person"],
              message: "engine/query may read only player-visible data: model/evidence (EvidenceView), model/query, model/ids, model/time, model/person.",
            },
            { group: ["../subsystems/*", "!../subsystems/types", "!../subsystems/vocab-types"], message: "engine/query may import only subsystem type declarations." },
            { group: ["../model/evidence"], importNames: ["EvidenceHidden", "Relevance"], message: "Hidden provenance and relevance never reach queries." },
          ],
        },
      ],
    },
  },

  // engine/player/: the player's own workspace (timeline, person pages, board, notebook). Like queries,
  // it reads only player data: its own model, ids, time and the query context (known entities).
  {
    files: ["engine/player/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["react", "react-*", "react/*"], message: "engine/ must not import React." },
            { group: ["node:*", "fs", "path", "os", "crypto"], message: "engine/ must stay free of Node built-ins; do I/O in compiler/." },
            { group: ["**/ui/**", "**/compiler/**"], message: "engine/ must not depend on ui/ or compiler/." },
            {
              group: ["../*", "!../model", "!../query"],
              message: "engine/player may read only player data: model/timeline, model/evidence (EvidenceView), model/ids, model/time and query/context.",
            },
            {
              group: ["../model/*", "!../model/timeline", "!../model/board", "!../model/notebook", "!../model/finding", "!../model/state", "!../model/evidence", "!../model/ids", "!../model/time", "!../model/person"],
              message: "engine/player may read only player data: model/timeline, model/board, model/notebook, model/finding, model/state (PlayerState), model/evidence (EvidenceView), model/ids, model/time, model/person.",
            },
            { group: ["../query/*", "!../query/context", "!../query/render", "!../query/identifiers"], message: "engine/player may import only the query context, how values are shown and how names match." },
            { group: ["../model/evidence"], importNames: ["EvidenceHidden", "Relevance"], message: "Hidden provenance and relevance never reach the player's workspace." },
            { group: ["../model/finding"], importNames: ["FactClaim", "FactAbsence", "Accepted", "Hint"], message: "What is true, and what the debrief would say, never reach the player's workspace." },
            { group: ["../model/state"], importNames: ["WorldRuntime", "CaseSave"], message: "Hidden world state never reaches the player's workspace." },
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
