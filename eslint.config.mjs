import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

// Same flat config as pos-ui: eslint-config-next 16.x ships a native flat-config array at this
// subpath, so no FlatCompat shim is needed (routing it through FlatCompat crashes with
// "Converting circular structure to JSON").
const eslintConfig = [
  {
    ignores: ["playwright-report/**", "test-results/**", "public/sw.js", "public/workbox-*.js", "public/swe-worker-*.js"],
  },
  ...nextCoreWebVitals,
];

export default eslintConfig;
