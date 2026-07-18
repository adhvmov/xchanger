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

    // Generated or vendored bundles. public/sw.js is emitted by serwist at
    // build time, and public/wasm/** is copied verbatim out of node_modules
    // by scripts/copy-wasm.mjs — linting third-party minified output produces
    // thousands of findings that can never be acted on.
    "public/sw.js",
    "public/sw.js.map",
    "public/wasm/**",
    "src-tauri/**",
  ]),
]);

export default eslintConfig;
