/** Exercise single-engine lifecycle and camera/state transfer without pretending to test WebGL. */
const assert=require('node:assert/strict'),{environment}=require('./module_fixture.cjs');
(async()=>{
 const {createRendererSession}=await environment().load('features/map/renderer-session.js');
 let active=0,maximum=0,failMount=false,release,events=[],created=[];
 const definition=mode=>({map(){let mounted=false;const view={center:[12.5,41.9],zoom:16,bearing:mode==='3d'?37:0,pitch:mode==='3d'?55:0};
  const map={getCenter:()=>({lng:view.center[0],lat:view.center[1]}),getZoom:()=>view.zoom,getBearing:()=>view.bearing,getPitch:()=>view.pitch,jumpTo:next=>Object.assign(view,next),setView:(center,zoom)=>Object.assign(view,{center:[center[1],center[0]],zoom})};
  const engine={mount(){if(failMount&&mode==='3d')throw Error('No GL');mounted=true;active++;maximum=Math.max(maximum,active);},dispose(){if(mounted)active--;mounted=false;},attach:factory=>factory(map),update(snapshot,rows){engine.last=[snapshot,rows];},contains:()=>true};created.push({mode,view,engine});return engine;}});
 const full=definition('3d'),light=definition('2d'),context={view:{mode:'3d'}},args={context,emit:(name,payload)=>events.push([name,payload])};
 const session=createRendererSession({args,initial:full,initialMode:'3d',lightweight:light,loadComplete:async()=>full});session.mount();const state={selectedId:'A/X',filters:{q:'exact'}},rows=[{id:'A/X'}];session.update(state,rows);
 assert(await session.switch('2d'));assert.equal(active,1);assert.equal(maximum,1);assert.equal(created.at(-1).view.zoom,17);assert.equal(created.at(-1).engine.last[0],state);assert.equal(created.at(-1).engine.last[1],rows);
 created.at(-1).view.center=[12.51,41.91];created.at(-1).view.zoom=18;
 assert(await session.switch('3d'));assert.equal(maximum,1);assert.equal(created.at(-1).view.zoom,17);assert.deepEqual(Array.from(created.at(-1).view.center),[12.51,41.91]);assert.equal(created.at(-1).view.bearing,37);assert.equal(created.at(-1).view.pitch,55);
 await session.switch('2d');failMount=true;assert.equal(await session.switch('3d'),false);assert.equal(session.mode,'2d');assert.equal(active,1);assert.equal(maximum,1);assert(events.some(([name,payload])=>name==='engineChanged'&&payload.failure));session.dispose();assert.equal(active,0);
 failMount=false;events=[];const pending=createRendererSession({args,initial:light,initialMode:'2d',lightweight:light,loadComplete:()=>new Promise(resolve=>{release=resolve;})});pending.mount();const work=pending.switch('3d');pending.dispose();release(full);assert.equal(await work,false);assert.equal(active,0);assert(!events.some(([name])=>name==='engineChanged'));
 failMount=true;const recovery=createRendererSession({args,initial:full,initialMode:'3d',lightweight:light,loadComplete:async()=>full});recovery.mount();assert.equal(active,0);assert(context.view.failed);assert(events.some(([name])=>name==='engineFailed'));assert(await recovery.switch('2d'));assert.equal(active,1);assert.equal(context.view.failed,false);recovery.dispose();assert.equal(active,0);
 console.log('PASS renderer session: one mounted engine, camera/scale/GL bearing/tilt, shared exact state, failure recovery and disposed async load');
})().catch(error=>{console.error(error);process.exitCode=1;});
