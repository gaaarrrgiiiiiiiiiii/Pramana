import { defineConfig } from "@playwright/test";

const port = process.env.PRAMANA_E2E_PORT || "3000";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL, channel: process.env.PRAMANA_BROWSER_CHANNEL || undefined },
  webServer: {
    command: "npm run start",
    env: { PORT: port },
    url: `${baseURL}/login`,
    reuseExistingServer: false,
  },
});
