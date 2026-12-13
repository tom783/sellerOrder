// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    // Code lives in apps/* and packages/*. Planning/design folders are not linted here.
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/next-env.d.ts",
      "docs/**",
      "design/**",
      "wiki/**",
      "03_outputs/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    ignores: ["apps/worker/**", "scripts/check-local-data.ts", "scripts/local.mjs"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["@sellerorder/worker", "@sellerorder/worker/**", "**/worker", "**/worker/**"], message: "worker 비밀·실행 모듈은 web·local·공유 패키지에서 가져올 수 없습니다." }] }],
      "no-restricted-syntax": ["error", {
        selector: "ImportExpression[source.type!='Literal'], ImportExpression[source.value=/worker/]",
        message: "worker 동적 import와 정적으로 확인할 수 없는 import는 비밀 경계 밖에서 허용하지 않습니다.",
      }, {
        selector: "CallExpression[callee.name='require']",
        message: "web·local·공유 패키지는 정적 ESM import를 사용해 worker 경계를 검사받아야 합니다.",
      }],
    },
  },
);
