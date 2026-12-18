/** Browser failures, coarse fallback and manual references preserve the last device fix. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 let pending,attempts=[],distance=0;const controller=new AbortController();
 const env=environment({navigator:{geolocation:{getCurrentPosition(ok,fail,options){attempts.push(options);pending={ok,fail};}}}});
 const {createOrigin}=await env.load('features/origin/index.js');const events=[];
 const origin=createOrigin({context:{cityName:'Roma'},scope:{signal:controller.signal},http:{},distanceFromCenter:()=>distance,contains:(lat,lng)=>lat>41&&lat<43&&lng>11&&lng<14,translate:key=>key,emit:(type,payload)=>events.push([type,payload])});
 origin.locate();origin.locate();assert.equal(attempts.length,1,'deduplicate pending fixes');assert(env.get('geo-btn').disabled);
 pending.fail({code:1});assert.equal(env.get('loc-status').textContent,'map.geo.denied');assert.equal(attempts.length,1,'denial must not retry');assert(!env.get('geo-btn').disabled);
 origin.locate();pending.fail({code:3});assert.equal(attempts.at(-1).enableHighAccuracy,false,'retry a precise timeout once with coarse accuracy');pending.fail({code:3});assert.equal(env.get('loc-status').textContent,'map.geo.timeout');
 origin.locate();pending.ok({coords:{latitude:41.9,longitude:12.5}});assert.equal(events.filter(([t])=>t==='reference').length,1);assert.equal(env.get('recenter-map').dataset.centered,'true');
 origin.set(41.8,12.4,'Manual reference');origin.update({userLoc:{lat:41.8,lng:12.4,label:'Manual reference'}});distance=17;origin.camera();assert.equal(env.get('recenter-map').dataset.centered,'false');origin.recenter();
 const reference=events.filter(([t])=>t==='reference').at(-1)[1];assert.equal(reference.lat,41.8);assert.equal(reference.lng,12.4,'recentering preserves the manual distance reference');assert.equal(JSON.stringify(events.filter(([t])=>t==='center').at(-1)[1]),JSON.stringify({lat:41.9,lng:12.5}));distance=16;origin.camera();assert.equal(env.get('recenter-map').dataset.centered,'true');distance=16.01;origin.camera();assert.equal(env.get('recenter-map').dataset.centered,'false');
 const before=events.filter(([t])=>t==='reference').length;
 origin.locate();const obsolete=pending;origin.set(41.8,12.4,'Newer manual reference');const afterManual=events.filter(([t])=>t==='reference').length;
 obsolete.ok({coords:{latitude:41.95,longitude:12.55}});assert.equal(events.filter(([t])=>t==='reference').length,afterManual,'a late device fix cannot overwrite a newer manual reference');
 origin.locate();pending.ok({coords:{latitude:45,longitude:9}});assert.equal(env.get('loc-status').textContent,'map.geo.outside');assert.equal(events.filter(([t])=>t==='reference').length,before+1);
 origin.locate();controller.abort();pending.ok({coords:{latitude:41.9,longitude:12.5}});assert.equal(events.filter(([t])=>t==='reference').length,before+1,'late fixes never mutate a disposed page');origin.dispose();
 const {screenDistanceFromCenter}=await env.load('features/map/camera.js');
 assert.equal(screenDistanceFromCenter({getSize:()=>({x:200,y:100}),latLngToContainerPoint:()=>({x:116,y:50}),project(){throw Error('World pixels are not viewport pixels');}},{lat:41.9,lng:12.5}),16);
 assert.equal(screenDistanceFromCenter({getContainer:()=>({clientWidth:200,clientHeight:100}),project:()=>({x:100,y:66})},{lat:41.9,lng:12.5}),16);
 assert.equal(screenDistanceFromCenter(null,{lat:41.9,lng:12.5}),null);
 const {positionMarkers}=await env.load('features/map/pins.js'),fix={lat:41.9,lng:12.5};
 assert.equal(positionMarkers({deviceLoc:fix,userLoc:fix}).length,1);const distinct=positionMarkers({deviceLoc:fix,userLoc:{lat:41.8,lng:12.4}});assert.equal(distinct.length,2);assert(distinct.find(marker=>marker.key==='reference').html.includes('reference-dot'));
 console.log('PASS: location denial/timeout, one coarse fallback, pending deduplication, separate manual/device points, bounds and late callbacks');
})().catch(error=>{console.error(error);process.exitCode=1;});
