import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Nested build output (e.g. a harness git worktree under .claude/) — the
    // root-only ".next/**" above doesn't catch these, so generalize it.
    "**/.next/**",
    ".claude/**",
    ".agents/**",
  ]),
]);

export default eslintConfig;
