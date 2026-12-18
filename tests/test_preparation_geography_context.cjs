/** A geography UUID route is explicit and must beat a different saved preference. */
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
 const {bootPreparationContext}=await import(pathToFileURL(path.resolve('app/frontend/static/js/features/community/context-links.js')));
 const previous=Object.fromEntries(['location','document','window','sessionStorage','BroadcastChannel','fetch'].map(key=>[key,globalThis[key]]));
 const A='10000000-0000-0000-0000-000000000001',B='10000000-0000-0000-0000-000000000002',moves=[],stored=[],requested=[];
 const location={href:'http://127.0.0.1:55123/community/geografia/'+A+'/20000000-0000-0000-0000-000000000001',
  pathname:'/community/geografia/'+A+'/20000000-0000-0000-0000-000000000001',origin:'http://127.0.0.1:55123',replace:url=>moves.push(url)};
 const root={querySelector:key=>key==='[data-preparation]'?{dataset:{preparation:A,preparationState:'working'}}:{content:'nonce'},
  documentElement:{dataset:{}},addEventListener:()=>{},removeEventListener:()=>{}};
 globalThis.window={addEventListener:()=>{}};globalThis.document=root;globalThis.location=location;
 globalThis.sessionStorage={getItem:()=>B,setItem:(key,id)=>stored.push(id)};
 globalThis.BroadcastChannel=class{addEventListener(){}removeEventListener(){}close(){}};
 globalThis.fetch=async url=>{requested.push(url);return {ok:true,json:async()=>({preparation_id:A,state:'working',metadata_revision:1})};};
 try {
  const context=await bootPreparationContext(root,location);
  assert.equal(requested.length,1);assert.equal(new URL(requested[0]).pathname.split('/').at(-1),A);
  assert.deepEqual(moves,[],'explicit geography route cannot redirect to a saved preparation');
  assert.equal(stored.at(-1),A);assert.equal(context.snapshot().current.preparation_id,A);context.dispose();
 } finally {for(const [key,value]of Object.entries(previous)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
 console.log('PASS explicit geography UUID context wins over a different tab preference');
})().catch(error=>{console.error(error);process.exitCode=1;});
