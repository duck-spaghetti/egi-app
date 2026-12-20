/** Explicit task-owned Map acceptance target; never start or adopt another server. */
const {defineConfig}=require('@playwright/test');
const target=new URL(process.env.EGI_MAP_ACCEPTANCE_URL||'http://127.0.0.1:55130');
if(target.hostname!=='127.0.0.1')throw Error('Explicit local acceptance target required');
module.exports=defineConfig({testDir:'../tests/browser',testMatch:'binding-map.spec.cjs',workers:1,timeout:45000,retries:0,
 outputDir:'../.local/binding-map/results',reporter:[['list'],['json',{outputFile:'../.local/binding-map/report.json'}]],
 use:{baseURL:target.origin,browserName:'chromium',locale:'it-IT',timezoneId:'Europe/Rome',trace:'retain-on-failure'}});
