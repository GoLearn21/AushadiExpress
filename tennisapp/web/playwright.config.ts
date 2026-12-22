/** Browser tests against the built app, the real API and a real Postgres (see e2e/stack.ts). */
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 4199), url = `http://localhost:${port}`;
export default defineConfig({
  testDir: "e2e", timeout: 20_000, expect: { timeout: 5_000 }, fullyParallel: true, workers: 2, reporter: [["line"]], forbidOnly: !!process.env.CI,
  use: {
    baseURL: url, trace: "off", permissions: ["microphone"], serviceWorkers: "block", timezoneId: "America/New_York",
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  },
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: "npx vite build --outDir dist-e2e/" + port + " --logLevel error && npx tsx e2e/stack.ts",
    env: { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: "e2e", E2E_PORT: String(port) },
    url: `${url}/api/status`, reuseExistingServer: false, timeout: 60_000, stdout: "ignore", stderr: "pipe",
  },
});
