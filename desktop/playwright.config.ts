import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const baseURL = "http://127.0.0.1:1420";
export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 90000,
  expect: { timeout: 20000 },
  use: {
    baseURL,
    channel: process.env.PIXEN_BROWSER || "msedge",
    viewport: { width: 1320, height: 860 },
    permissions: ["clipboard-read", "clipboard-write"],
  },
  webServer: {
    command: "node node_modules/vite/bin/vite.js",
    url: baseURL,
    env: { PIXEN_HOME: mkdtempSync(join(tmpdir(), "pixen-test-")) },
  },
});
