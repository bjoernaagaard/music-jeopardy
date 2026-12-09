import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".gemini/**",
    "internal/web/dist/**",
    "internal/web/src/*.gen.ts",
  ],
});
