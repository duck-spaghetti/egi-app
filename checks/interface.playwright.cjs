/** Lane C fixtures never reuse another listener or a person's browser storage. */
const {defineConfig} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
module.exports = defineConfig({
  testDir: '../tests/browser', testMatch: '**/interface.spec.cjs', workers: 1,
  timeout: 30000, retries: 0,
  outputDir: '../.local/egi_lane_c/results',
  reporter: [['list'], ['json', {outputFile: '../.local/egi_lane_c/interface.json'}]],
  use: {baseURL: 'http://127.0.0.1:55130', browserName: 'chromium',
    viewport: {width: 1280, height: 900}, locale: 'it-IT', timezoneId: 'Europe/Rome',
    trace: 'retain-on-failure'},
  webServer: {
    command: quote(process.env.EGI_CHECK_PYTHON || 'python3') + ' -m uvicorn checks.interface_fixture:app --host 127.0.0.1 --port 55130 --no-access-log',
    cwd: require('node:path').resolve(__dirname, '..'),
    url: 'http://127.0.0.1:55130/__fixtures/health', reuseExistingServer: false, timeout: 15000,
  },
});
