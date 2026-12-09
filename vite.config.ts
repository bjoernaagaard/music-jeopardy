import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const webRoot = path.resolve(import.meta.dirname, "internal/web");

export default defineConfig({
  root: webRoot,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(webRoot, "src"),
    },
  },
  build: {
    outDir: path.resolve(webRoot, "dist"),
    emptyOutDir: true,
    assetsDir: "assets",
    rolldownOptions: {
      input: {
        board: path.resolve(webRoot, "board.html"),
        host: path.resolve(webRoot, "host.html"),
        player: path.resolve(webRoot, "player.html"),
      },
    },
  },
});
