/** Attach only to an explicitly identified owned B/C preview; never start/adopt a DB. */
const {defineConfig} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
if (!process.env.EGI_CATALOGUE_REAL_URL || !process.env.EGI_CATALOGUE_REAL_PROOF) {
  throw new Error('An owned real Rome preview URL and SQL evidence file are required');
}
const target = new URL(process.env.EGI_CATALOGUE_REAL_URL);
if (target.protocol !== 'http:' || target.username || target.password || target.hostname !== '127.0.0.1' ||
    Number(target.port) < 55120 || Number(target.port) > 55139 || target.pathname !== '/map') {
  throw new Error('The preview must use the agreed isolated B/C loopback range and /map');
}
module.exports = defineConfig({
  testDir: '../tests/browser', testMatch: '**/catalogue-real.spec.cjs', workers: 1, retries: 0, timeout: 60000,
  outputDir: '../.local/egi_lane_c/catalogue-real/results',
  reporter: [['list'], ['json', {outputFile: '../.local/egi_lane_c/catalogue-real/browser.json'}]],
  use: {baseURL: target.origin, browserName: 'chromium', viewport: {width: 1366, height: 900},
    locale: 'it-IT', timezoneId: 'Europe/Rome', trace: 'off'},
});
