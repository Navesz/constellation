import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // What a person reads lives in lib/i18n, in both languages; names and codes are exceptions.
  {
    files: ["app/**/*.tsx"],
    rules: {
      "react/jsx-no-literals": ["error", {
        allowedStrings: [
          "Constellation", "Markdown", "HTML", "JSON", "API",
          "@", "—", "·", "×", "↗", "✦", "!", ".", ". ",
        ],
      }],
      "no-restricted-syntax": ["error", {
        selector: "JSXAttribute[name.name=/^(aria-label|aria-description|alt|title|label)$/] :matches(Literal[value=/\\p{L}{2}/u], TemplateElement[value.raw=/\\p{L}{2}/u])",
        message: "Take this text from the dictionary in lib/i18n.",
      }, {
        selector: ":matches(JSXElement, JSXFragment) > JSXExpressionContainer > :matches(ConditionalExpression, LogicalExpression) Literal[value=/\\p{L}{2}/u]:not(JSXAttribute Literal):not(BinaryExpression Literal):not(MemberExpression Literal)",
        message: "Take this text from the dictionary in lib/i18n.",
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Staged copy of the app and local scratch files.
    ".pages/**",
    "work/**",
  ]),
]);

export default eslintConfig;
