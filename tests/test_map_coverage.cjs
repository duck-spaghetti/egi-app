/** Regress camera coverage with measured pitched/rotated views and listener ownership. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {coverageCorrection,constrainCoverage}=await environment().load('features/map3d/coverage.js');
 const bounds=[[12.234,41.655],[12.856,42.141]],center={lng:12.545,lat:41.975935};
 assert.equal(coverageCorrection(bounds,[[12.3,41.8],[12.7,42]],center,12),null);
 const rotated=coverageCorrection(bounds,[[12.167885,41.694961],[12.922115,42.255675]],center,10.136869);
 assert(rotated.zoom>10.4 && rotated.zoom<10.5,'rotation requires enough zoom to cover the viewport');
 const pitched=coverageCorrection(bounds,[[11.809166,41.766025],[13.280834,42.753239]],center,10.136869);
 assert(pitched.zoom>11.3 && pitched.zoom<11.5,'60-degree pitch needs more zoom than rotation alone');
 assert(pitched.center[1]<center.lat,'north-looking viewport is centered farther south');
 const handlers=new Map();let view=[[12.3,41.8],[12.7,42]],jumps=0;
 const map={getBounds:()=>({toArray:()=>view}),getCenter:()=>center,getZoom:()=>10,
  on:(event,fn)=>handlers.set(event,fn),off:(event,fn)=>{if(handlers.get(event)===fn)handlers.delete(event);},
  jumpTo(){jumps++;handlers.get('move')();view=[[12.3,41.8],[12.7,42]];}};
 const dispose=constrainCoverage(map,bounds);assert.equal(jumps,0);
 view=[[12,41.5],[13,42.5]];handlers.get('move')();assert.equal(jumps,1,'recursive move from correction does not loop');
 view=[[12,41.5],[13,42.5]];handlers.get('resize')();assert.equal(jumps,2,'viewport resizing is constrained too');
 dispose();assert.equal(handlers.size,0,'map disposal releases camera listeners');
 console.log('PASS: whole-viewport coverage, pitched Mercator correction, movement/resize and cleanup');
})().catch(error=>{console.error(error);process.exitCode=1;});
