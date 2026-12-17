/** The transport scopes only local requests and never leaks its token to a provider. */
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
 const {localFetch,bindPreparationNavigation}=await import(pathToFileURL(path.resolve('app/frontend/static/js/features/community/local-request.js')));
 const previous={location:globalThis.location,document:globalThis.document,fetch:globalThis.fetch};
 const calls=[],moves=[],pid='10000000-0000-0000-0000-000000000001';let listener,saved=0,allow=false;
 globalThis.location={href:'http://127.0.0.1:55123/community/catalogo?preparation='+pid,origin:'http://127.0.0.1:55123',assign:url=>moves.push(url)};
 globalThis.document={querySelector:key=>key==='[data-preparation]'?{dataset:{preparation:pid}}:{content:'form-secret'},
  addEventListener:(name,fn)=>{listener=fn;},removeEventListener:()=>{listener=null;}};
 globalThis.fetch=async(...args)=>{calls.push(args);return {ok:true};};
 try {
  await localFetch('/api/queue/draft',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(new URL(calls[0][0]).searchParams.get('preparation'),pid);
  assert.equal(calls[0][1].headers.get('X-EGI-Local-Token'),'form-secret');
  await localFetch('https://provider.invalid/search',{method:'POST'});
  assert.equal(calls[1][1].headers,undefined,'provider never receives the local token');
  await localFetch('/api/community/preparazioni/'+pid);
  assert.equal(new URL(calls[2][0]).searchParams.has('preparation'),false,'modern target already lives in its path');
  const dispose=bindPreparationNavigation({beforeLeave:async()=>{saved++;return allow;}});
  const event=()=>({button:0,target:{closest:()=>({href:'/community/storico',target:'',hasAttribute:()=>false})},preventDefault(){this.prevented=true;}});
  let click=event();await listener(click);assert.equal(click.prevented,true);assert.equal(moves.length,0,'failed save keeps this page');
  allow=true;click=event();await listener(click);assert.equal(saved,2);assert.equal(new URL(moves[0]).searchParams.get('preparation'),pid);
  dispose();assert.equal(listener,null);
 } finally {for(const [key,value]of Object.entries(previous)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
 console.log('PASS local transport: scoped URL/token, no provider leakage, save failure and explicit navigation');
})().catch(error=>{console.error(error);process.exitCode=1;});
