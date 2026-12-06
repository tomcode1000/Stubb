import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Devnet tests need Docker and a running network; they only run with STUBB_DEVNET=1.
    testTimeout: 30_000,
  },
});
