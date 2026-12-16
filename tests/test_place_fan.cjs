/** Verify connected hit areas and usable fan positions at the edges of a phone. */
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {environment}=require('./module_fixture.cjs');

(async()=>{
 const {overlappingPlaces,fanSlots}=await environment().load('features/map/place-fan.js');
 const marker=(x,y)=>({hit:{left:x-22,right:x+22,top:y-22,bottom:y+22}});
 const a=marker(40,40),b=marker(40,40),c=marker(80,40),d=marker(120,40),outside=marker(164,40);
 assert.deepEqual(new Set(overlappingPlaces(a,[a,b,c,d,outside])),new Set([a,b,c,d]));
 const bounds={left:4,top:4,right:316,bottom:400};
 const obstacle={left:4,right:90,top:140,bottom:250};
 for(const origin of [{x:18,y:19},{x:302,y:386},{x:160,y:205}]){
  const slots=fanSlots(origin,bounds,12,[obstacle]);
  assert.equal(slots.length,12);
  for(const [index,slot] of slots.entries()){
   assert(slot.x>=26&&slot.x<=294&&slot.y>=26&&slot.y<=378);
   assert(slot.x-22>=90||slot.x+22<=4||slot.y-22>=250||slot.y+22<=140);
   assert(slots.slice(0,index).every(other=>Math.hypot(slot.x-other.x,slot.y-other.y)>=52-1e-8));
  }
 }
 const captions=fanSlots({x:160,y:120},bounds,8,[],{width:140,height:85});
 assert(captions.length>=2);
 for(const [i,p] of captions.entries()){
  assert(p.x-70>=bounds.left&&p.x+70<=bounds.right&&p.y+63<=bounds.bottom);
  assert(captions.slice(0,i).every(q=>Math.abs(p.x-q.x)>=140||Math.abs(p.y-q.y)>=85),'captions never collide');
 }
 const glyph=(x)=>({hit:{left:x-15,right:x+15,top:25,bottom:55}});
 const near=glyph(40),separate=glyph(72);assert.equal(overlappingPlaces(near,[near,separate]).length,1,'touch padding alone is not a glyph overlap');
 const circle=(x,y)=>({...marker(x,y),point:{x,y},radius:15});const diag=circle(25,25),zero=circle(0,0);assert.equal(overlappingPlaces(zero,[zero,diag]).length,1,'diagonal padding corners do not join visible circles');
 const markers=Array.from({length:600},(_,i)=>marker((i%30)*60,Math.floor(i/30)*60));
 markers.push(marker(0,0));
 const start=performance.now();
 for(let i=0;i<1000;i++)assert.equal(overlappingPlaces(markers[0],markers).length,2);
 console.log(`PASS: overlapping targets, edge layout, control clearance; 600-marker scan averaged ${((performance.now()-start)/1000).toFixed(3)} ms`);
})().catch(error=>{console.error(error);process.exitCode=1;});
