import {defineConfig} from "vitest/config";

// Unit tests for pure helpers, no docs embedding or browser needed.
export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
  },
});
