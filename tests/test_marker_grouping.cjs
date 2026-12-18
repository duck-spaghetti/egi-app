/** Verify conserved exact card identities and deterministic footprint groups at every zoom. */
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks'),{environment}=require('./module_fixture.cjs');
(async()=>{
 const {clusterSites,groupCardCount,groupChoice,clusterAppearance}=await environment().load('features/map/grouping.js');
 const make=(key,lng,ids)=>({key,lng,lat:0,serviceIds:ids,choose:()=>({items:ids.map(id=>({id,address:key})),matched:new Set(ids)})});
 const input=[make('X',0,['A/X','B/X']),make('Y',20,['A/Y']),make('remote',300,['C/Z'])],before=JSON.stringify(input),project=([x,y])=>({x,y});
 for(const zoom of [10,15,18,19]){
  const groups=clusterSites(input,project,zoom);assert.equal(groups.length,2);const group=groups.find(group=>group.members.length===2);assert.equal(groupCardCount(group.members),3);const choice=groupChoice(group.members);assert.equal(choice.items.length,3);assert.equal(choice.matched.size,3);assert.equal(choice.points.length,2);assert(choice.grouped&&choice.frameGroup);
  assert.equal(JSON.stringify(groups.map(group=>group.members.map(site=>site.key))),JSON.stringify(clusterSites([...input].reverse(),project,zoom).map(group=>group.members.map(site=>site.key))),'input order never changes membership');
 }
 assert.equal(clusterSites([make('left',0,['A']),make('right',45,['B'])],project).length,2,'nearby non-overlapping targets are not clustered');
 assert.equal(JSON.stringify(input),before,'display grouping never changes the source coordinates');
 assert.equal(groupCardCount([make('obs1',0,['A']),make('obs2',0,['A'])]),1,'observation anchors are not additional readable cards');
 for(const angle of [0,.5,1.3]){const project=([x,y])=>({x:x*Math.cos(angle)-y*Math.sin(angle),y:x*Math.sin(angle)+y*Math.cos(angle)});assert.equal(groupCardCount(clusterSites(input,project).find(group=>group.members.length===2).members),3);}
 const dense=Array.from({length:2000},(_,i)=>make(String(i),0,['card/'+i])),start=performance.now(),groups=clusterSites(dense,project);assert.equal(groups.length,1);assert.equal(groupCardCount(groups[0].members),2000);
 const spread=clusterSites(Array.from({length:1000},(_,i)=>({...make(String(i),i%40*10,['card/'+i]),lat:Math.floor(i/40)*10})),project);assert.equal(spread.reduce((sum,g)=>sum+g.members.length,0),1000);for(let i=0;i<spread.length;i++)for(let j=i+1;j<spread.length;j++)assert(Math.hypot(spread[i].point.x-spread[j].point.x,spread[i].point.y-spread[j].point.y)>=(spread[i].members.length>1?clusterAppearance(spread[i].cards.size).size:44)/2+(spread[j].members.length>1?clusterAppearance(spread[j].cards.size).size:44)/2);
 console.log('PASS deterministic any-zoom grouping,3exactcards/2sites, unique observations,source invariance,rotation,2000coincident; CPUms '+(performance.now()-start).toFixed(2));
})().catch(error=>{console.error(error);process.exitCode=1;});
