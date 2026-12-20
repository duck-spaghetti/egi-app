/** Explicit owned native acceptance origin, with no synthetic persistence routes. */
const {defineConfig}=require('@playwright/test');
const target=new URL(process.env.EGI_MAP_NATIVE_URL);
if(target.hostname!=='127.0.0.1')throw Error('owned loopback origin required');
module.exports=defineConfig({testDir:'../tests/browser',testMatch:'contextual-reports-native.spec.cjs',workers:1,timeout:60000,retries:0,
 outputDir:'../.local/contextual-native/results',reporter:'list',use:{baseURL:target.origin,browserName:'chromium',locale:'it-IT',timezoneId:'Europe/Rome',trace:'retain-on-failure'}});
