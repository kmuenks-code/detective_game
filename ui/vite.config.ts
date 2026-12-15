import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const repo = fileURLToPath(new URL("..", import.meta.url));

// The UI reads case packages straight from cases/, settings/ and rules/ (import.meta.glob), so the
// dev server may serve files from the whole repository.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  server: { fs: { allow: [repo] } },
  // Every case package is bundled into the app (a few hundred kB of JSON), hence the higher limit.
  build: { outDir: fileURLToPath(new URL("../dist/ui", import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
