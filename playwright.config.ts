import { defineConfig, devices } from "@playwright/test";

/**
 * The port the suite runs against.
 *
 * ENG-003: the suite always starts its own server, on the `default` pack, and
 * never reuses one. A dev server started by hand on 8091 serves the pack in
 * `.env.development`, so reusing it failed every named record (twelve failures
 * instead of the true result). The suite's port is 8092 unless E2E_PORT names
 * another, so a running dev server is left alone.
 *
 * ENG-006: the server binds to 127.0.0.1 and the suite browses 127.0.0.1, so a
 * machine or CI runner without IPv6 still runs it.
 */
const PORT = process.env.E2E_PORT ? Number(process.env.E2E_PORT) : 8092;
const HOST = "127.0.0.1";

/**
 * E2E smoke config for the MarComm demo app.
 * The app serves under /marcomm/ on a Vite dev server of the suite's own.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://${HOST}:${PORT}/marcomm/`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    /**
     * Pinned to the `default` pack, not the app's default world.
     *
     * These are fixture-based specs: they assert on named records and on
     * specific locales (ja-JP for the CJK face, ar-SA for RTL). Packs share
     * record SHAPES and STATE COVERAGE, not content — the renewable pack
     * carries de-DE where this one carries ja-JP, per its own spec — so the
     * assertions are only meaningful against the pack they were written for.
     * Same reasoning as `getPackDB('default')` in src/test/ai-review.test.ts.
     *
     * Verifying a specific pack renders is a separate run:
     *   VITE_DEMO_PACK=renewable npm run dev   (then point Playwright at it)
     */
    // vite.config.ts takes its port from PORT and its host from VITE_HOST.
    command: `PORT=${PORT} VITE_HOST=${HOST} VITE_DEMO_PACK=default npm run dev`,
    url: `http://${HOST}:${PORT}/marcomm/`,
    reuseExistingServer: false,
  },
});
