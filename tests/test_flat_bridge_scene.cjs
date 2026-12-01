/** Optional flat artifact corruption, global layer order and flat-only lifecycle fallback. */
const assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{fixture,settleScene}=require('./helpers/bridge-scene.cjs');
const hash=body=>createHash('sha256').update(body).digest('hex');
function artifacts(levels=[2,1]){
 const frame={origin:[12.5,41.9],scale:[82856.76132645206,111320],units:'metres'},files=new Map(),chunks=[];
 for(let n=0;n<levels.length;n++){
  const id=n.toString(16).padStart(16,'0'),bounds=[12.49,41.89,12.51,41.91];
  const bridge={id,sourceWayIds:[n+1],layer:levels[n],kind:'major_road',wet:false,deckHeight:0,depthMethod:'illustrative-six-metres',bounds,
   values:[0,0,0,.57,.60,.62,1,1,0,0,.57,.60,.62,1,1,1,0,.57,.60,.62,1],indices:[0,1,2],
   groups:['shadow','shadow','shadow','piers','edge','curb','deck'].map(name=>({name,first:0,count:name==='deck'?3:0})),
   line:[[12.5,41.9],[12.5001,41.9]],footprint:[[12.5,41.9],[12.5001,41.9],[12.5001,41.9001],[12.5,41.9]]};
  const data={format:1,model:'flat-bridges-v1',dataset:'20261201T120000Z',frame,bridges:[bridge]},body=Buffer.from(JSON.stringify(data)),sha256=hash(body),key=`${n}-2-0`,url=`${key}-${sha256.slice(0,16)}.json.gz`;
  const chunk={id:key,url,sha256,bytes:body.length,gzipBytes:body.length,bounds,bridges:[id]};chunks.push(chunk);files.set(url,body);
 }
 const index={format:1,model:'flat-bridges-v1',dataset:'20261201T120000Z',frame,inputs:{source:{capture:'retained',sha256:'b'.repeat(64)}},meshRevision:'a'.repeat(64),bridgeCount:levels.length,chunks};
 const body=Buffer.from(JSON.stringify(index));files.set('index.json.gz',body);
 return {index,files,descriptor:{url:'flat-bridge-mesh/index.json.gz',bytes:body.length,gzipBytes:body.length,sha256:hash(body)}};
}
(async()=>{
 const {validateFlatIndex,validateFlatChunk}=await import('../app/frontend/static/js/features/map3d/flat-bridge-data.js');
 const {createBridgeScene}=await import('../app/frontend/static/js/features/map3d/bridge-scene.js');
 const {egiStyle}=await import('../app/frontend/static/js/features/map3d/style.js');
 const a=artifacts(),f=fixture();f.map.addLayer({id:'bridge-plan',type:'fill',paint:{'fill-opacity':1}});
 assert.equal(validateFlatIndex(a.index,a.index.dataset),a.index);
 for(const change of [{model:'continuous-bridges-v1'},{bridgeCount:999},{chunks:[a.index.chunks[0],a.index.chunks[0]]},{frame:{...a.index.frame,scale:[1,1]}}])assert.throws(()=>validateFlatIndex({...a.index,...change},a.index.dataset));
 const chunk=a.index.chunks[0],value=JSON.parse(a.files.get(chunk.url)),b=value.bridges[0];
 assert.equal(validateFlatChunk(value,chunk,a.index),96);
 for(const change of [{deckHeight:1},{layer:0},{values:[NaN,0,0,1,1,1,1]},{groups:[]},{indices:[0,1,1000]}])assert.throws(()=>validateFlatChunk({...value,bridges:[{...b,...change}]},chunk,a.index));
 const make=(f,a,fetcher)=>createBridgeScene({...f,base:'/map3d/'+a.index.dataset,version:a.index.dataset,descriptor:a.descriptor,flat:true,fetcher});
 let fail=false;
 const fetcher=async url=>url==='/map3d/active'?new globalThis.Response(JSON.stringify({availability:'available',version:a.index.dataset})):fail&&!url.endsWith('index.json.gz')?new globalThis.Response('',{status:404}):new globalThis.Response(a.files.get(url.split('/').at(-1)));
 const scene=make(f,a,fetcher);await scene.initialized;
 assert.equal(scene.stats().ready,false);assert.equal(f.layers.get('bridge-plan').paint['fill-opacity'],1);
 f.map.render();assert.equal(scene.stats().ready,true);assert.equal(f.layers.get('bridge-plan').paint['fill-opacity'],0);
 assert.equal(f.layers.get('egi-flat-bridges').renderingMode,'2d');assert.equal(scene.stats().gpuBytes,192);
 const draws=f.drawCalls();assert(draws[0].vao.id>draws[1].vao.id,'global source layer1 renders before layer2 across chunks');
 assert.deepEqual(f.depthState(),{write:true,test:true},'2D compositing restores native GL depth state');
 f.lose();assert.equal(scene.stats().ready,false);assert.equal(scene.stats().gpuBytes,0);f.restore();f.map.render();assert.equal(scene.stats().ready,true);
 const missing=fixture();missing.map.addLayer({id:'bridge-plan',type:'fill',paint:{'fill-opacity':1}});
 fail=true;const failure=make(missing,a,fetcher);await failure.initialized;
 assert.match(failure.stats().error,/unavailable/);assert.equal(missing.layers.get('bridge-plan').paint['fill-opacity'],1);assert(!missing.sources.has('bridge-native'),'flat errors must never install raised/stepped fallback');
 fail=false;await failure.retry();missing.map.render();assert.equal(failure.stats().ready,true);failure.dispose();
 f.map.removeLayer('egi-flat-bridges');assert.equal(f.layers.get('bridge-plan').paint['fill-opacity'],1);f.map.fire('idle');await settleScene(scene,f.map);assert.equal(scene.stats().ready,true,'flat layer removal/style recovery preserves coverage: '+JSON.stringify(scene.stats()));scene.dispose();assert.equal(scene.stats().gpuBytes,0);assert.equal([...f.events.values()].reduce((n,s)=>n+s.size,0),0);
 const many=artifacts(Array(9).fill(1)),over=fixture();over.map.addLayer({id:'bridge-plan',type:'fill',paint:{}});let requests=0;
 const blocked=make(over,many,async url=>{requests++;return new globalThis.Response(many.files.get(url.split('/').at(-1)));});await blocked.initialized;
 assert.match(blocked.stats().error,/budget/);assert.equal(requests,1);assert(!over.sources.has('bridge-native'));assert.equal(over.layers.get('bridge-plan').paint['fill-opacity'],1);blocked.dispose();
 const style=egiStyle('/new',true,null,true),plan=style.layers.find(l=>l.id==='bridge-plan');
 assert.equal(style.sources.bridges.url,'pmtiles:///new/flat-bridge-plan.pmtiles');assert.deepEqual(plan.layout['fill-sort-key'],['get','layer']);
 assert(!style.layers.some(l=>['decks-3d','piers-3d','parapets-3d','bridge-shadow'].includes(l.id)));
 assert(style.layers.filter(l=>l.id.startsWith('bridge-label-')).every(l=>l.metadata['egi:lift']===0&&JSON.stringify(l.filter).includes('["!=",["get","label"],false]')));
 console.log('PASS: flat contract validation, optional style, source-level ordering, flat-only fallback/retry, GL/context recovery and bounds');
})().catch(error=>{console.error(error);process.exitCode=1;});
