import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Tests run on UTC's clock everywhere, as on CI: a test that assumes the machine's own zone fails here too.
// Set before Vitest starts its workers, which inherit it; only under Vitest, so `vite dev` keeps the machine's clock.
if (process.env.VITEST) process.env.TZ = "UTC";

const apiTarget = process.env.PERIPLO_API_URL ?? "http://localhost:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    // Same-origin in development too, as in the image, where the API serves the console.
    proxy: { "/api": apiTarget, "/health": apiTarget },
  },
  test: {
    // loom-front's testing entry imports vitest, an optional peer. npm hoists loom-front to the workspace root but
    // keeps vitest in this app, so Node could not resolve it from there: Vitest processes loom-front itself instead.
    server: { deps: { inline: ["@massivedatascope/loom-front"] } },
    // Coverage is a root option: Vitest ignores it inside a project. Only the app
    // source counts, so tests, fixtures and the dev mock API stay out.
    coverage: {
      provider: "v8",
      reporter: ["lcov", "text-summary"],
      reportsDirectory: "coverage",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["**/*.d.ts"],
    },
    projects: [
      {
        extends: true,
        test: { name: "unit", environment: "node", include: ["tests/**/*.test.ts"] },
      },
      {
        extends: true,
        // A docblock cannot name a path, so component tests get their DOM environment here.
        test: {
          name: "dom",
          environment: "./tests/jsdom-with-node-fetch.ts",
          setupFiles: ["./tests/testing-library.ts"],
          testTimeout: 15_000,
          include: ["tests/**/*.test.tsx"],
        },
      },
    ],
  },
});
