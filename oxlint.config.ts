import { defineConfig } from "oxlint";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import landmines from "ultracite/oxlint/landmines";
import react from "ultracite/oxlint/react";
import shadcn from "ultracite/oxlint/shadcn";

export default defineConfig({
  env: core.env,
  extends: [core, react, shadcn, landmines, antiSlop],
  ignorePatterns: [
    ...(core.ignorePatterns ?? []),
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".gemini/**",
    "internal/web/dist/**",
    "internal/web/src/*.gen.ts",
  ],
  overrides: [
    {
      files: ["internal/web/src/components/ui/**"],
      rules: {
        "eslint/func-style": "off",
        "eslint/max-lines-per-function": "off",
        "eslint/no-shadow": "off",
        "jsx-a11y/label-has-associated-control": "off",
        "shadcn/no-arbitrary-values": "off",
        "shadcn/no-raw-colors": "off",
        "shadcn/no-restyle": "off",
        "typescript/no-shadow": "off",
      },
    },
  ],
  jsPlugins: [...shadcn.jsPlugins, ...landmines.jsPlugins],
  options: { typeAware: true },
  rules: {
    "eslint/max-lines-per-function": [
      "error",
      { max: 75, skipBlankLines: true, skipComments: true },
    ],
    "import/no-cycle": "error",
  },
});
