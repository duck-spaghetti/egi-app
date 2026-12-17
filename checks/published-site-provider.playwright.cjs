/** Offline consumer of B's real published SQL/model export; no catalogue API or DB. */
const base = require('./interface.playwright.cjs');
module.exports = {...base, testMatch: '**/published-site-provider.spec.cjs',
  outputDir: '../.local/egi_lane_c/b116-results',
  reporter: [['list'], ['json', {outputFile: '../.local/egi_lane_c/b116-provider.json'}]],
};
