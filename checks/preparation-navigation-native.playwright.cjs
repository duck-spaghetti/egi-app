/** Owned C PostgreSQL/production B editor; no existing HTTP listener is reused. */
const {defineConfig} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const path = require('node:path');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const root = path.resolve(__dirname, '..');
module.exports = defineConfig({
  testDir: path.join(root, 'tests/browser'), testMatch: '**/preparation-navigation-native.spec.cjs', workers: 1, retries: 0, timeout: 20000,
  outputDir: path.join(root, '.local/egi_lane_c/preparation-navigation-native/results'),
  reporter: [['list'], ['json', {outputFile: path.join(root, '.local/egi_lane_c/preparation-navigation-native/report.json')}]],
  use: {baseURL: 'http://127.0.0.1:55136', browserName: 'chromium', viewport: {width: 390, height: 844},
    locale: 'it-IT', timezoneId: 'Europe/Rome', trace: 'retain-on-failure'},
  webServer: {command: quote(process.env.EGI_CHECK_PYTHON || 'python3') + ' -m uvicorn checks.preparation_navigation_native_fixture:app --host 127.0.0.1 --port 55136 --no-proxy-headers --no-access-log',
    cwd: process.env.EGI_PREPARATION_TEST_SOURCE, url: 'http://127.0.0.1:55136/__fixture_health', reuseExistingServer: false, timeout: 15000},
});
