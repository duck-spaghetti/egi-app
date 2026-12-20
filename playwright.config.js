/** Isolated synthetic app; real visitor profiles and existing previews are never reused. */
import {createRequire} from 'node:module';
const {defineConfig}=createRequire(import.meta.url)('@playwright/test');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const port = process.env.EGI_BROWSER_PORT || '4341';
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Invalid isolated browser port');
const run = process.env.EGI_CHECK_RUN_ID || 'manual';
if (!/^[a-zA-Z0-9_-]+$/.test(run)) throw new Error('Invalid run identity');
const artifact = '.local/checks/browser/' + run;
const origin = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir:'./tests/browser', timeout:30000, workers:1, retries:0,
  outputDir:artifact+'/results/'+(process.env.EGI_BROWSER_PROJECT || 'all'), reporter:[['list'],['json',{outputFile:artifact+'/report-'+(process.env.EGI_BROWSER_PROJECT || 'all')+'.json'}]],
  use:{baseURL:origin, browserName:'chromium', viewport:{width:1440,height:1000},
    locale:'it-IT', timezoneId:'Europe/Rome', trace:'retain-on-failure'},
  webServer:{command:quote(process.env.EGI_CHECK_PYTHON || 'python3')+' -m uvicorn checks.fixture_app:app --host 127.0.0.1 --port '+port+' --no-access-log',
    url:origin+'/__fixtures/health',reuseExistingServer:false,timeout:15000},
  projects:['browser','offline','pdf'].map(name=>({name,testMatch:`**/${name}.spec.js`}))
});
