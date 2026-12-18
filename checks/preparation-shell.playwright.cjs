/** B's exact preparation surface plus C's shell, isolated from every database. */
const {defineConfig} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
module.exports = defineConfig({
  testDir: '../tests/browser', testMatch: '**/preparation-shell.spec.cjs', workers: 1, retries: 0, timeout: 15000,
  outputDir: '../.local/egi_lane_c/preparation-shell/results',
  reporter: [['list'], ['json', {outputFile: '../.local/egi_lane_c/preparation-shell/report.json'}]],
  use: {baseURL: 'http://127.0.0.1:55134', browserName: 'chromium', viewport: {width: 1280, height: 900},
    locale: 'it-IT', timezoneId: 'Europe/Rome', trace: 'retain-on-failure'},
  webServer: {command: quote(process.env.EGI_CHECK_PYTHON || 'python3') + ' -m uvicorn checks.preparation_shell_fixture:app --host 127.0.0.1 --port 55134 --no-access-log',
    cwd: require('node:path').resolve(__dirname, '..'), url: 'http://127.0.0.1:55134/__fixture_health', reuseExistingServer: false, timeout: 15000},
});
