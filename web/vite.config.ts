import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// `--mode preview` builds one self-contained HTML file (for sandboxed previews).
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react(), ...(mode === "preview" ? [viteSingleFile()] : [])],
  build: {
    outDir: mode === "preview" ? "dist-preview" : "dist",
    chunkSizeWarningLimit: 1200,
  },
}));
