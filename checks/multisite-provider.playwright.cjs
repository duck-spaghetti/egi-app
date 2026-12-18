/** Render an explicitly supplied owned SQL export; this is not an HTTP/DB integration mount. */
const base = require('./interface.playwright.cjs');
module.exports = {...base, testMatch: '**/multisite-provider.spec.cjs',
  outputDir: '../.local/egi_lane_c/b115-results',
  reporter: [['list'], ['json', {outputFile: '../.local/egi_lane_c/b115-provider.json'}]],
};
