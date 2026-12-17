/** Owned DB-backed lane-B library; never reuse an existing HTTP listener. */
const {defineConfig}=require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const quote=value=>"'"+value.replaceAll("'","'\\''")+"'";
module.exports=defineConfig({
 testDir:'../tests/browser',testMatch:'**/preparation-library.spec.cjs',workers:1,retries:0,timeout:30000,
 outputDir:'../.local/egi_lane_b_library/results',reporter:[['list'],['json',{outputFile:'../.local/egi_lane_b_library/browser.json'}]],
 use:{baseURL:'http://127.0.0.1:55123',browserName:'chromium',viewport:{width:1366,height:900},locale:'it-IT',timezoneId:'Europe/Rome',trace:'retain-on-failure'},
 webServer:{command:quote(process.env.EGI_CHECK_PYTHON || 'python3')+' -m uvicorn checks.preparation_library_fixture:app --host 127.0.0.1 --port 55123 --no-proxy-headers --no-access-log',
  cwd:require('node:path').resolve(__dirname,'..'),url:'http://127.0.0.1:55123/__fixture_health',reuseExistingServer:false,timeout:15000}
});
