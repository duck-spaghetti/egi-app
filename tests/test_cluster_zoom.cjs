/** Cluster activation always zooms before opening a fan. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {clusterZoom}=await environment().load('features/map/grouping.js');
 for(const pitch of [0,30,55])for(const zoom of [12,16,18]){
  const coincident={members:[{lat:41.9,lng:12.49},{lat:41.9,lng:12.49}]};
  const nearby={members:[{lat:41.9,lng:12.49},{lat:41.90001,lng:12.49}]};
  assert.equal(clusterZoom(coincident,zoom,19),19);
  assert.equal(clusterZoom(nearby,zoom,19),Math.min(19,zoom+2));
  assert.equal(clusterZoom(nearby,19,19),null);
 }
 console.log('PASS cluster zoom precedes fan');
})().catch(error=>{console.error(error);process.exitCode=1;});
