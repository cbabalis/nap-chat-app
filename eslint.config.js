import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier";

export default tseslint.config(
  { ignores: ["dist", "dev-dist", "coverage", "playwright-report", "test-results"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended, eslintConfigPrettier],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      // SEC-25: user text must render as React text nodes only.
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "Do not use dangerouslySetInnerHTML (SEC-25).",
        },
      ],
    },
  },
  {
    // Server and shared code: Node globals, and SQL only as tagged templates (SEC-40).
    files: ["server/**/*.ts", "shared/**/*.ts"],
    ignores: ["server/migrate.ts", "server/testdb.ts"],
    languageOptions: { globals: globals.node },
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='unsafe']",
          message: "No sql.unsafe() outside server/migrate.ts: use tagged templates (SEC-40).",
        },
      ],
    },
  },
  {
    files: ["server/migrate.ts", "server/testdb.ts", "scripts/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["tests/e2e/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["*.config.ts", "*.config.js"],
    languageOptions: { globals: globals.node },
  },
);
