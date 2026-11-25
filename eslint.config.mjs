// Lints the Herdr panel and its tests. Kept free of imports so pre-commit can run ESLint without
// a package.json.
export default [
  {
    files: ["mods/**/*.js", "tests/**/*.mjs"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module" },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-dupe-class-members": "error",
      "no-const-assign": "error",
      "no-self-assign": "error",
      "no-constant-condition": "error",
      "no-fallthrough": "error",
      "no-var": "error",
      "prefer-const": "error",
      eqeqeq: "error",
    },
  },
  {
    files: ["tests/**/*.mjs"],
    languageOptions: { globals: { URL: "readonly" } },
  },
];
