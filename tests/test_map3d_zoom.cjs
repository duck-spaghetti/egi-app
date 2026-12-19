/** Gesture behavior at the existing map seam: stable nodes, anchors, coalescing and teardown. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const frames=new Map();let id=0,gl,writes=0,described=0,panX=0,panY=0;
 const ui={getBoundingClientRect:()=>({left:45,right:145,top:100,bottom:335,width:100,height:235})};
 const container={clientWidth:1280,clientHeight:800,getBoundingClientRect:()=>({left:0,top:0}),parentElement:{querySelectorAll:()=>[ui]}};
 const env=environment(),createElement=env.document.createElement;
 env.document.createElement=()=>{
  const el=createElement(),path=createElement();let html='';
  el.style.setProperty=(name,value)=>el.style[name]=value;
  const query=el.querySelector.bind(el);el.querySelector=selector=>selector?query(selector):path;
  const descriptor=Object.getOwnPropertyDescriptor(el,'innerHTML');Object.defineProperty(el,'innerHTML',{get:()=>descriptor.get.call(el),set:value=>{writes++;descriptor.set.call(el,value);}});
  return el;
 };
 const markers=[],events=[];
 class MapLibre{
  constructor(){gl=this;this.zoom=17;this.handlers={};}
  on(k,f){(this.handlers[k]||=[]).push(f);}off(k,f){this.handlers[k]=(this.handlers[k]||[]).filter(h=>h!==f);}
  fire(k){for(const f of this.handlers[k]||[])f();}addControl(c){c.onAdd?.(this);}
  getCenter(){return {lat:41.9,lng:12.5};}getPitch(){return 45;}getZoom(){return this.zoom;}getMaxZoom(){return 19;}jumpTo(options){this.last=options;}
  project([x,y]){return {x:600+(x-12.5)*30000+panX,y:400+(y-41.9)*30000+panY};}
  unproject([x,y]){return {lng:12.5+(x-600-panX)/30000,lat:41.9+(y-400-panY)/30000};}
  getContainer(){return container;}remove(){}
 }
 class Marker{
  constructor(o){this.o=o;markers.push(this);}setLngLat(ll){this.ll=ll;return this;}
  addTo(){return this;}remove(){this.removed=true;}getElement(){return this.o.element;}
 }
 const {createMap3d}=await env.load('features/map3d/index.js');
 const {createSites}=await env.load('features/map/sites.js');
 const rows=[0,1,2].map(i=>({id:String(i),title:`Civic ${10+i*2}`,longitude:12.5+i*.00001,latitude:41.9}));
 const state={pois:rows,selectedId:'0'},sites=createSites({context:{canonical:true},snapshot:()=>state});
 const map=createMap3d({context:{longitude:12.5,latitude:41.9,map3d:{base:'/map3d/test'}},sites,
  describe:p=>{described++;return {title:p.title,category:{slug:'test',label:'Test'},status:{kind:'open',label:'Open'}};},
  emit:(...args)=>events.push(args),maplibre:{Map:MapLibre,Marker,NavigationControl:class{}},reduceMotion:true,
  frame:fn=>{frames.set(++id,fn);return id;},cancelFrame:id=>frames.delete(id)});
 map.mount();map.update(state,rows);
 const original=markers.filter(m=>!m.removed),buttons=original.map(m=>m.getElement().children[0]);
 const flush=()=>gl.fire('render');
 let htmlWrites=writes;const descriptions=described;
 gl.zoom=16.75;gl.fire('move');gl.zoom=16.5;gl.fire('move');assert.equal(writes,htmlWrites,'camera events defer writes to the map render frame');
 flush();
 const offsets=original.map(m=>Array.from(m.ll));
 panX=-530;panY=-180;gl.fire('move');flush();
 gl.fire('moveend');assert.deepEqual(original.map(m=>Array.from(m.ll)),offsets,'settled layout also ignores UI and viewport obstacles');
 panX=0;panY=0;gl.fire('move');flush();gl.fire('moveend');htmlWrites=writes;
 gl.project=([x,y])=>({x:600-(x-12.5)*30000,y:400+(y-41.9)*30000});gl.fire('move');flush();
 assert.equal(writes,htmlWrites,'rotation placement must not replace pin content');
 gl.zoom=17;gl.fire('move');flush();
 assert.equal(writes,htmlWrites,'zoom must not replace labels or pin content');assert.equal(described,descriptions,'zoom must not reformat services');
 assert.equal(original.length,1,'nearby source anchors form one compact group');assert.deepEqual(Array.from(original[0].ll),[12.500009999999998,41.9],'only the aggregate display anchor is averaged');
 assert.equal(rows[0].longitude,12.5);assert.equal(rows[1].longitude,12.50001);assert.equal(rows[2].longitude,12.50002,'authoritative anchors remain unchanged');
 assert.deepEqual(markers.filter(m=>!m.removed),original,'gesture keeps the same focusable group node');
 gl.zoom=13.9;gl.fire('move');flush();assert.equal(buttons[0].textContent,'3');assert.equal(buttons[0].getAttribute('aria-current'),'true','selected member stays identifiable in the group');
 gl.zoom=17;gl.fire('move');gl.fire('moveend');assert.equal(frames.size,0,'settled layout cancels pending gesture work');
 assert(events.some(([type])=>type==='cameraChanged'),'settled movements report the camera for the recenter control');
 gl.zoom=18.5;const choices=events.filter(([type])=>type==='choose').length;const camera=gl.last;buttons[0].click();assert.equal(events.filter(([type])=>type==='choose').length,choices,'fan does not open a group sheet');assert.equal(gl.last,camera,'service-scale clusters expand without camera zoom');assert.equal(gl.zoom,18.5);gl.fire('movestart');gl.fire('moveend');assert.equal(map.markerCount(),1,'manual movement dismisses the fan');
 for(let i=0;i<20;i++){gl.fire('move');assert.equal(frames.size,0,'layout uses the map render frame, not a second RAF');map.servicesVisible(false);assert.equal(frames.size,0);map.servicesVisible(true);assert.equal(map.markerCount(),1);}
 gl.fire('move');assert.equal(frames.size,0,'layout uses the map render frame, not a second RAF');map.dispose();assert.equal(frames.size,0);
 gl.fire('move');assert.equal(frames.size,0,'disposed map never schedules late work');
 console.log('PASS: camera layout preserves dot anchors, markup, identity and lifecycle ownership');
})().catch(e=>{console.error(e);process.exitCode=1;});
