/** The actual renderer must avoid creating/reformatting hundreds of offscreen service buttons on a pan. */
const assert=require('node:assert/strict');const {performance}=require('node:perf_hooks');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment(),{createMap3d}=await env.load('features/map3d/index.js');
 const createElement=env.document.createElement;env.document.createElement=()=>{const el=createElement();el.style.setProperty=(name,value)=>el.style[name]=value;return el;};
 const {createSites}=await env.load('features/map/sites.js');let gl,described=0;const markers=[];
 const container={clientWidth:1280,clientHeight:720};
 class Map {constructor(){gl=this;this.handlers={};}on(k,f){(this.handlers[k]||=[]).push(f);}off(k,f){this.handlers[k]=(this.handlers[k]||[]).filter(h=>h!==f);}fire(k){for(const f of this.handlers[k]||[])f();}addControl(c){c.onAdd?.(this);}getCenter(){return {lat:41.9,lng:12.5};}getPitch(){return 45;}getZoom(){return 17;}project([x,y]){return {x:640+(x-12.5)*30000,y:360+(y-41.9)*30000};}getContainer(){return container;}remove(){} }
 class Marker {constructor(o){this.o=o;markers.push(this);}setLngLat(){return this;}addTo(){return this;}remove(){this.removed=true;}getElement(){return this.o.element;} }
 const pois=Array.from({length:600},(_,i)=>({id:i,title:'Service '+i,longitude:12.2+i%30*.02,latitude:41.7+Math.floor(i/30)*.02}));
 const state={pois},sites=createSites({context:{canonical:true},snapshot:()=>state});
 const map=createMap3d({context:{longitude:12.5,latitude:41.9,map3d:{base:'/map3d/test'},boundsWest:12.2,boundsEast:12.9,boundsSouth:41.6,boundsNorth:42.2},sites,describe:p=>{described++;return {title:p.title,kind:p.kind||'Service type',category:{slug:'a',label:'A'},status:p.status||{kind:'unknown',label:'Unknown'}};},emit(){},maplibre:{Map,Marker,NavigationControl:class{}},reduceMotion:true});
 map.mount();map.update(state,pois);described=0;const timings=[];
 for(let i=0;i<20;i++){const start=performance.now();gl.fire('moveend');timings.push(performance.now()-start);}
 const result={markers:map.markerCount(),describedOnPan:described,p50:timings.sort((a,b)=>a-b)[10]};console.log(JSON.stringify(result));
 if(!process.argv.includes('--baseline')){assert(map.markerCount()<30,'only viewport service markers should be mounted');assert.equal(described,0,'camera moves reuse formatted service data');}
 const adjacent=[{id:'near-a',title:'Via Uno 10',longitude:12.5,latitude:41.9},{id:'near-b',title:'Via Uno 12',longitude:12.50001,latitude:41.9},{id:'near-c',title:'Via Uno 14',longitude:12.50002,latitude:41.9}];
 state.pois=adjacent;map.update(state,adjacent);
 const live=markers.filter(m=>!m.removed);assert.equal(live.length,3);
 live.forEach((m,i)=>assert.equal(m.getElement().querySelector('.place-target').title.includes(adjacent[i].title),true));
 assert.equal(adjacent[1].longitude,12.50001,'dots preserve exact source coordinates');
 const names=live.map(m=>m.getElement().querySelector('.place-name'));assert(names.some(n=>n.hidden),'dense views suppress labels instead of displacing dots');
 map.dispose();
})().catch(e=>{console.error(e);process.exitCode=1;});
