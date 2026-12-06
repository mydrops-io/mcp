import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // A developer's own key or server must never reach a test.
    env: { MYDROPS_API_KEY: "", MYDROPS_API_URL: "" },
  },
});
