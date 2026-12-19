/** Fan expansion retains the camera projection at any zoom. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {clusterSites,expandCluster,clusterZoom}=await environment().load('features/map/grouping.js');
 for(const zoom of [12,16,19])for(const pitch of [0,30,55]){
  assert.equal(clusterZoom(zoom,19),zoom<17.5?Math.min(17.5,zoom+2):null);
  const members=[{key:'a',lat:0,lng:0,serviceIds:['a']},{key:'b',lat:0,lng:0,serviceIds:['b']}];
  const project=([lng,lat])=>({x:300+lng*2**zoom,y:300+lat*2**zoom*Math.cos(pitch*Math.PI/180)});
  const group=clusterSites(members,project)[0];
  const fan=expandCluster(group,point=>[point.x,point.y],{width:600,height:600});
  assert.equal(fan.length,2);
  assert(fan.every(member=>member.spider));
 }
 console.log('PASS fan at current projection');
})().catch(error=>{console.error(error);process.exitCode=1;});
