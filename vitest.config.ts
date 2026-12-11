import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Whole-page flows take 2-3s alone and exceed the 5s default when every file
    // runs at once. A real hang still fails at this limit.
    testTimeout: 20_000,
    // Whole-page tests are memory hungry. Measured on an 8 GB machine: at 4 workers
    // one test ran for 67s, past the runner's fixed 60s channel timer, which logs
    // an unhandled error. At 3 the slowest is 15s, for about 10s more in total.
    //
    // The route sweeps load the whole app in every worker, so alongside the rest the
    // same timer fired again. `npm test` runs them as a second step at 2 workers. The
    // limit has to stay here: this vitest reads maxWorkers from the root config only.
    maxWorkers: 3,
  },
  resolve: {
    alias: [
      /* ENG-002: the app loads one pack per page load; tests read every pack up front. */
      {
        find: /^@\/data\/seed\/packSource$/,
        replacement: path.resolve(__dirname, "./src/data/seed/packSource.eager.ts"),
      },
      { find: "@", replacement: path.resolve(__dirname, "./src") },
    ],
  },
});
