import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      // Private, cookie-authenticated media and crop/blob previews use the same img markup as the original design.
      "@next/next/no-img-element": "off",
    },
  },
  globalIgnores([".next/**", "next-env.d.ts"]),
]);
