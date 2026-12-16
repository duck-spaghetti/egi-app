/** Check the real transition kernel without substituting a browser authority store. */
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const A='10000000-0000-0000-0000-000000000001',B='10000000-0000-0000-0000-000000000002',C='10000000-0000-0000-0000-000000000003';
(async()=>{
 const {createPreparationContext}=await import(pathToFileURL(path.resolve('app/frontend/static/js/features/community/preparation-context.js')));
 const calls=[],preferences=[];let failure=false,saveFailure=false,uncertain=false,reconciliations=0,cleared=0;
 const context=createPreparationContext({load:async id=>{calls.push(id);if(failure)throw Object.assign(Error(),{code:'context_unavailable'});return {preparation_id:id,metadata_revision:1};},
  save:async()=>{if(saveFailure)throw Error('save_failed');return uncertain?{uncertain:true,receipt:'retained-receipt'}:{committed:true};},
  reconcile:async(_,receipt)=>{assert.equal(receipt,'retained-receipt');reconciliations++;return {committed:true};},
  onClear:()=>cleared++,storage:{getItem:()=>B,setItem:(key,id)=>preferences.push([key,id])}});
 await context.open({explicit:A,defaultId:C});assert.deepEqual(calls,[A],'explicit identity wins');
 const lease=context.lease();context.markDirty();saveFailure=true;
 await assert.rejects(context.switchTo(B),/save_failed/);assert.equal(context.snapshot().current.preparation_id,A);assert.equal(context.snapshot().dirty,true);
 assert.equal(lease.accepts(),false,'failed transition also invalidates old request leases');
 saveFailure=false;uncertain=true;await context.switchTo(B);assert.equal(reconciliations,1);assert.equal(context.snapshot().dirty,false);
 assert.equal(preferences.at(-1)[1],B);assert.equal(cleared,2,'clear only after a verified target');
 failure=true;await assert.rejects(context.switchTo(C));assert.equal(context.snapshot().current.preparation_id,B);
 assert.equal(context.snapshot().phase,'open');assert.equal(preferences.at(-1)[1],B,'failed target does not replace preference');
 let resolved;const late=new Promise(resolve=>{resolved=resolve;});
 const racing=createPreparationContext({load:id=>id===A?late:Promise.resolve({preparation_id:id}),save:async()=>({committed:true})});
 const earlier=racing.switchTo(A);await racing.switchTo(B);resolved({preparation_id:A});assert.equal(await earlier,null);
 assert.equal(racing.snapshot().current.preparation_id,B,'late response never replaces latest context');
 const unavailable=createPreparationContext({load:async()=>{throw Object.assign(Error(),{code:'preparation_not_found'});},storage:{getItem:()=>B}});
 await assert.rejects(unavailable.open({explicit:A,defaultId:C}));
 assert.equal(unavailable.snapshot().current,null,'explicit missing context has no fallback');
 let listener,warning=0;
 const channel={addEventListener:(name,fn)=>{listener=fn;},removeEventListener:()=>{},postMessage:()=>{}};
 const memory=createPreparationContext({load:async id=>({preparation_id:id,metadata_revision:1}),save:async()=>({committed:true}),
  storage:{getItem:()=>{throw Error();},setItem:()=>{throw Error();}},channel,onExternal:()=>warning++});
 await memory.open({defaultId:A});listener({data:{preparation_id:A,revision:2}});assert.equal(warning,1);
 assert.equal(memory.snapshot().current.preparation_id,A,'other tab only warns');
 const active=memory.lease();memory.dispose();assert.equal(active.accepts(),false);
 context.dispose();racing.dispose();unavailable.dispose();
 console.log('PASS preparation context: explicit identity, save failure, uncertain receipt, stale responses, storage denial, cross-tab warning and disposal');
})().catch(error=>{console.error(error);process.exitCode=1;});
