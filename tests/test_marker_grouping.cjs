/** Verify conserved exact card identities and deterministic footprint groups at every zoom. */
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks'),{environment}=require('./module_fixture.cjs');
(async()=>{
 const {clusterSites,groupCardCount,groupChoice,clusterAppearance,expandCluster,canExpandCluster}=await environment().load('features/map/grouping.js');
 const make=(key,lng,ids)=>({key,lng,lat:0,serviceIds:ids,choose:()=>({items:ids.map(id=>({id,address:key})),matched:new Set(ids)})});
 const input=[make('X',0,['A/X','B/X']),make('Y',20,['A/Y']),make('remote',300,['C/Z'])],before=JSON.stringify(input),project=([x,y])=>({x,y});
 for(const zoom of [10,15,18,19]){
  const groups=clusterSites(input,project,zoom);assert.equal(groups.length,2);const group=groups.find(group=>group.members.length===2);assert.equal(groupCardCount(group.members),3);const choice=groupChoice(group.members);assert.equal(choice.items.length,3);assert.equal(choice.matched.size,3);assert.equal(choice.points.length,2);assert(choice.grouped&&choice.frameGroup);
  assert.equal(JSON.stringify(groups.map(group=>group.members.map(site=>site.key))),JSON.stringify(clusterSites([...input].reverse(),project,zoom).map(group=>group.members.map(site=>site.key))),'input order never changes membership');
 }
 assert.equal(clusterSites([make('left',0,['A']),make('right',45,['B'])],project).length,2,'nearby non-overlapping targets are not clustered');
 assert.equal(JSON.stringify(input),before,'display grouping never changes the source coordinates');
 const grouped=clusterSites(input,project).find(g=>g.members.length===2),fan=expandCluster(grouped,p=>[p.x,p.y],{width:373,height:741});
 assert.equal(fan.length,2);assert.equal(fan[0].site,grouped.members[0]);assert.equal(fan[0].members.length,1);assert(fan.every(g=>g.spider));assert(Math.hypot(fan[0].point.x-fan[1].point.x,fan[0].point.y-fan[1].point.y)>=44);assert.equal(JSON.stringify(input),before,'expansion never changes source positions');

 const a=fan[0].point,b=fan[1].point;assert(Math.abs((a.x-grouped.point.x)*(b.y-grouped.point.y)-(a.y-grouped.point.y)*(b.x-grouped.point.x))>1,'two legs must open as a V rather than an opposed pair');
 const paired=expandCluster({...grouped,point:{x:200,y:300}},p=>[p.x,p.y],{width:800,height:741});assert(paired.every(p=>p.point.y>300),'two targets form a V on the same side of the anchor');
 assert(canExpandCluster(grouped,{projectAtMax:site=>({x:site.lng,y:site.lat})}));assert(!canExpandCluster(grouped,{projectAtMax:site=>({x:site.lng*10,y:site.lat})}));assert(canExpandCluster({members:[make('a',0,['a']),make('b',0,['b'])]}));assert(!canExpandCluster(grouped,{projectAtMax:site=>({x:site.lng,y:site.lat}),perspective:true,viewportHeight:30}),'uncertain perspective never triggers early expansion');
 const many=expandCluster(clusterSites(Array.from({length:32},(_,i)=>make('site'+i,0,['id'+i])),project)[0],p=>[p.x,p.y],{width:816,height:741});for(let i=0;i<many.length;i++)for(let j=i+1;j<many.length;j++)assert(Math.abs(many[i].point.x-many[j].point.x)>=44||Math.abs(many[i].point.y-many[j].point.y)>=44,'spiral targets must not overlap');
 const eight=expandCluster(clusterSites(Array.from({length:8},(_,i)=>make('site'+i,0,['id'+i])),project)[0],p=>[p.x,p.y],{width:373,height:741});for(let i=0;i<eight.length;i++)for(let j=i+1;j<eight.length;j++)assert(Math.abs(eight[i].point.x-eight[j].point.x)>=44||Math.abs(eight[i].point.y-eight[j].point.y)>=44,'expanded 44px targets must not overlap');
 const cx=eight.reduce((s,p)=>s+p.point.x,0)/8,cy=eight.reduce((s,p)=>s+p.point.y,0)/8,radii=eight.map(p=>Math.hypot(p.point.x-cx,p.point.y-cy));assert(Math.max(...radii)-Math.min(...radii)<1,'eight sites use one regular circle');
 assert.equal(groupCardCount([make('obs1',0,['A']),make('obs2',0,['A'])]),1,'observation anchors are not additional readable cards');
 for(const angle of [0,.5,1.3]){const project=([x,y])=>({x:x*Math.cos(angle)-y*Math.sin(angle),y:x*Math.sin(angle)+y*Math.cos(angle)});assert.equal(groupCardCount(clusterSites(input,project).find(group=>group.members.length===2).members),3);}
 const dense=Array.from({length:2000},(_,i)=>make(String(i),0,['card/'+i])),start=performance.now(),groups=clusterSites(dense,project);assert.equal(groups.length,1);assert.equal(groupCardCount(groups[0].members),2000);
 const spread=clusterSites(Array.from({length:1000},(_,i)=>({...make(String(i),i%40*10,['card/'+i]),lat:Math.floor(i/40)*10})),project);assert.equal(spread.reduce((sum,g)=>sum+g.members.length,0),1000);for(let i=0;i<spread.length;i++)for(let j=i+1;j<spread.length;j++)assert(Math.hypot(spread[i].point.x-spread[j].point.x,spread[i].point.y-spread[j].point.y)>=(spread[i].members.length>1?clusterAppearance(spread[i].cards.size).size:44)/2+(spread[j].members.length>1?clusterAppearance(spread[j].cards.size).size:44)/2);
 console.log('PASS deterministic any-zoom grouping,3exactcards/2sites, unique observations,source invariance,rotation,2000coincident; CPUms '+(performance.now()-start).toFixed(2));
})().catch(error=>{console.error(error);process.exitCode=1;});
