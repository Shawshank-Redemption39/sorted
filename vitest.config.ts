import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts", "tests/**/*.test.ts"],
    // Database tests share one local Postgres, so run files one after another.
    fileParallelism: false,
  },
});
