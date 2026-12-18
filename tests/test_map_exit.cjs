/** Outgoing links preserve Map state across cancel, async return and popup failures. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {bindMapExits}=await environment().load('features/map/exit.js');
 const location=new URL('http://localhost/map?catalogue=trial%2Ftest&vista=3d');
 function fixture({approved=true,blocked=false,prepare=async href=>href}={}){
  const listeners={},log=[],popup={opener:{secret:true},closed:false,document:{createElement:tag=>tag==='a'?{click(){log.push(['navigate',this.href]);}}:{},head:{append:node=>log.push(['policy',node.name,node.content])},body:{append:node=>assert.equal(node.rel,'noopener noreferrer')}},location:{replace:href=>log.push(['navigate',href])},close(){this.closed=true;log.push(['close']);}};
  const dispose=bindMapExits({root:{addEventListener:(name,fn)=>listeners[name]=fn},location,
   confirm:message=>{log.push(['confirm',message]);return approved;},open:()=>{log.push(['open']);return blocked?null:popup;},prepare,notify:text=>log.push(['notice',text])});
  const click=(href='/community/preparazioni',{type='click',button=type==='auxclick'?1:0,prevented=false,...extra}={})=>{
   const link={href:new URL(href,location).href,hasAttribute:()=>false};const event={type,button,...extra,defaultPrevented:prevented,target:{closest:()=>link},preventDefault(){log.push(['prevent']);},stopImmediatePropagation(){log.push(['stop']);}};
   return listeners[type](event);
  };return {click,popup,log,dispose};
 }
 const original=location.href;
 const cancel=fixture({approved:false});await cancel.click();assert.deepEqual(cancel.log.map(x=>x[0]),['prevent','stop','confirm']);
 for(const href of ['/map?vista=2d','#sheet','tel:123','mailto:a@example.invalid']){const f=fixture();await f.click(href);assert.deepEqual(f.log,[]);}
 let release,calls=0;const deferred=fixture({prepare:href=>{calls++;return new Promise(resolve=>release=()=>resolve(href+'?return=receipt'));}});
 const pending=deferred.click();assert.equal(calls,1);assert.match(deferred.log.find(x=>x[0]==='confirm')[1],/Vuoi uscire dalla mappa/);assert.equal(deferred.popup.opener,null);assert.deepEqual(deferred.log[3],['open']);assert(deferred.log.some(row=>row[0]==='policy'&&row[2]==='no-referrer'));
 await deferred.click();assert.equal(calls,1);assert.equal(deferred.log.filter(row=>row[0]==='confirm').length,1);release();await pending;
 assert.equal(deferred.log.at(-1)[1],'http://localhost/community/preparazioni?return=receipt');assert.equal(location.href,original);
 const blocked=fixture({blocked:true,prepare:()=>{throw Error('must not request');}});await blocked.click();assert.match(blocked.log.at(-1)[1],/bloccato/);
 const failure=fixture({prepare:async()=>{throw Error('permission_denied');}});await failure.click();assert(failure.popup.closed);assert.match(failure.log.at(-1)[1],/invariati/);assert.equal(location.href,original);
 const external=fixture();await external.click('https://example.invalid/path',{type:'auxclick',button:1});assert.equal(external.popup.opener,null);assert.equal(external.log.at(-1)[1],'https://example.invalid/path');
 const modified=fixture();await modified.click('/community',{ctrlKey:true});assert.equal(modified.log.filter(x=>x[0]==='confirm').length,1);
 const closed=fixture({prepare:async href=>href});closed.popup.closed=true;await closed.click();assert(!closed.log.some(x=>x[0]==='navigate'));assert.match(closed.log.at(-1)[1],/chiusa/);
 cancel.dispose();deferred.dispose();console.log('PASS outgoing confirmation/cancel, same-map exemption, safe async popup, duplicate click, blocked/failed/closed popup and original state');
})().catch(error=>{console.error(error);process.exitCode=1;});
