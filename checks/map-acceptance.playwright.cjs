/** Run production Map journeys against the isolated synthetic application only. */
const {defineConfig}=require('@playwright/test');
const run=process.env.EGI_CHECK_RUN_ID||require('node:crypto').randomUUID();
if(!/^[a-zA-Z0-9_-]+$/.test(run))throw Error('Invalid run identity');
const port=process.env.EGI_MAP_TEST_PORT||'4341';
if(!/^\d+$/.test(port)||Number(port)<1024||Number(port)>65535||[55126,55128,55130,55132].includes(Number(port)))throw Error('Invalid test port');
const origin='http://127.0.0.1:'+port;
const python=process.env.EGI_CHECK_PYTHON||'python3';
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
module.exports=defineConfig({testDir:'../tests/browser',testMatch:'binding-map.spec.cjs',
 workers:1,timeout:45000,retries:0,outputDir:'../.local/checks/browser/'+run+'/map-results',
 reporter:[['list'],['json',{outputFile:'../.local/checks/browser/'+run+'/map-report.json'}]],
 use:{baseURL:origin,browserName:'chromium',viewport:{width:1440,height:1000},
 locale:'it-IT',timezoneId:'Europe/Rome',trace:'retain-on-failure'},
 webServer:{cwd:require('node:path').resolve(__dirname,'..'),command:quote(python)+' -m uvicorn checks.fixture_app:app --host 127.0.0.1 --port '+port+' --no-access-log',
 url:origin+'/__fixtures/health',reuseExistingServer:false,timeout:15000}});
