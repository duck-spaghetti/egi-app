/** Native visible-building hits suppress road names, with bounded settled-view work. */
const assert=require('node:assert/strict');
(async()=>{
 const {attachStreetNames,STREET_NAME_CHECKS,STREET_PROJECTED_VERTICES}=await import('../app/frontend/static/js/features/map3d/street-names.js');
 const events=new Map(),layers=new Set(['street-name','parts-3d']),filters=[];let checks=0,projections=0;
 const features=Array.from({length:5000},(_,i)=>({properties:{rid:i+1,name:'Street '+i,kind:'minor_road'},geometry:{type:'LineString',coordinates:[[10+i,20],[60+i,20]]}}));
 const map={querySourceFeatures:()=>features,queryRenderedFeatures:p=>{checks++;return p[0]<70?[{layer:{id:'parts-3d'}}]:[];},project:p=>{projections++;return {x:p[0],y:p[1]};},getZoom:()=>18,isStyleLoaded:()=>true,getLayer:id=>layers.has(id),getCanvas:()=>({clientWidth:1000,clientHeight:800}),setFilter:(id,filter)=>filters.push(filter),on:(event,fn)=>events.set(event,fn),off:event=>events.delete(event)};
 const dispose=attachStreetNames(map);events.get('idle')();assert(checks<=STREET_NAME_CHECKS);assert(projections<=STREET_PROJECTED_VERTICES);assert(!filters[0][2][2][1].includes(1),'a road hidden by a building is not admitted');assert(filters[0][2][2][1].length);
 const count=checks;events.get('idle')();assert.equal(checks,count,'no repeated work on unchanged idle');dispose();assert.equal(events.size,0);
 console.log('PASS: bounded idle-only road-name occlusion and disposal');
})().catch(error=>{console.error(error);process.exitCode=1;});
