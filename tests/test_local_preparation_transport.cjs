/** The transport scopes only local requests and never leaks its token to a provider. */
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
 const {localFetch,bindPreparationNavigation}=await import(pathToFileURL(path.resolve('app/frontend/static/js/features/community/local-request.js')));
 const previous={location:globalThis.location,document:globalThis.document,fetch:globalThis.fetch};
 const calls=[],moves=[],approved=[],sequence=[],pid='10000000-0000-0000-0000-000000000001';let listener,saved=0,allow=false;
 globalThis.location={href:'http://127.0.0.1:55123/community/catalogo?preparation='+pid,origin:'http://127.0.0.1:55123',assign:url=>{sequence.push('assign');moves.push(url);}};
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
  const dispose=bindPreparationNavigation({beforeLeave:async()=>{sequence.push('guard');saved++;return allow;}});
  const event=()=>({button:0,target:{closest:()=>({href:'/community/storico',target:'',hasAttribute:()=>false,dispatchEvent:event=>{sequence.push('approved');approved.push(event);}})},preventDefault(){this.prevented=true;}});
  let click=event();await listener(click);assert.equal(click.prevented,true);assert.equal(moves.length,0,'failed save keeps this page');assert.equal(approved.length,0,'no close event after a denied save');
  allow=true;click=event();await listener(click);assert.equal(saved,2);assert.equal(new URL(moves[0]).searchParams.get('preparation'),pid);
  assert.deepEqual(sequence,['guard','guard','approved','assign']);
  assert.equal(approved.length,1);assert.equal(approved[0].type,'egi:community-navigation-approved');
  assert.equal(approved[0].bubbles,true);assert.equal(approved[0].detail,undefined,'plain event carries no payload');
  for(const modification of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{button:1},{defaultPrevented:true}]){
   click=Object.assign(event(),modification);await listener(click);
  }
  for(const target of ['_blank','other-tab','_parent','_top']){
   const anchor={href:'/community/storico',target,hasAttribute:()=>false,dispatchEvent:()=>{throw Error('wrong browsing context');}};
   click={...event(),target:{closest:()=>anchor}};await listener(click);
  }
  assert.equal(saved,2,'modified and other-context clicks never ask the editor');
  assert.equal(approved.length,1);assert.equal(moves.length,1);
  dispose();assert.equal(listener,null);
  let errors=0;
  let unbind=bindPreparationNavigation({beforeLeave:async()=>{throw Error('save failed');},onError:()=>{errors++;}});
  await listener(event());assert.equal(errors,1);assert.equal(approved.length,1);assert.equal(moves.length,1);unbind();
  let release;
  unbind=bindPreparationNavigation({beforeLeave:()=>new Promise(resolve=>{release=resolve;})});
  const first=listener(event());await listener(event());
  assert.equal(approved.length,1,'waiting or repeated clicks cannot close the panel');
  release(true);await first;
  assert.equal(approved.length,2,'one approved event for the completed guard');assert.equal(moves.length,2);
  assert.deepEqual(sequence.slice(-2),['approved','assign']);unbind();
  // Map exit uses the same dirty guard, preserving its authorized opaque receipt.
  globalThis.location.href='http://127.0.0.1:55123/community/preparazioni/'+pid+'?catalogue=trial%2F'+pid+'&return=opaque-return';
  allow=false;
  unbind=bindPreparationNavigation({beforeLeave:async()=>allow});
  const link=href=>({...event(),target:{closest:()=>({href,target:'',hasAttribute:()=>false,dispatchEvent:event=>approved.push(event)})}});
  const before=moves.length;
  await listener(link('/map?return=opaque-return'));
  assert.equal(moves.length,before,'a denied dirty exit cannot navigate to Map');
  allow=true;
  await listener(link('/map?return=opaque-return'));
  let destination=new URL(moves.at(-1));
  assert.equal(destination.pathname,'/map');assert.equal(destination.searchParams.get('return'),'opaque-return');
  assert.equal(destination.searchParams.has('preparation'),false,'Map keeps only its server-authorized context receipt');
  await listener(link('/community/storico'));
  destination=new URL(moves.at(-1));
  assert.equal(destination.searchParams.get('catalogue'),'trial/'+pid);
  assert.equal(destination.searchParams.get('return'),'opaque-return');
  await listener(link('/community/preparazioni/20000000-0000-0000-0000-000000000002'));
  destination=new URL(moves.at(-1));
  assert.equal(destination.searchParams.has('catalogue'),false,'another preparation never inherits the current catalogue');
  assert.equal(destination.searchParams.has('return'),false,'another preparation never inherits its receipt');
  unbind();

 } finally {for(const [key,value]of Object.entries(previous)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
 console.log('PASS local transport: scoped URL/token, no provider leakage, save failure, async approval order and browsing-context denials');
})().catch(error=>{console.error(error);process.exitCode=1;});
