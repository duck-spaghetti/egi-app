/** Preserve the first navigation camera across nested previews and cancellation. */
const assert=require('node:assert/strict');
const {environment,element}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();env.document.querySelector=()=>null;env.document.getElementById=()=>null;
 const {Lifecycle}=await env.load('lifecycle.js');
 const {createPreviewNavigation}=await env.load('pages/preview-navigation.js');
 const scope=new Lifecycle(),host=element();host.getBoundingClientRect=()=>({top:0});
 let pitch=46,zoom=14,restores=[],stops=0;
 const map={getContainer:()=>host,getCenter:()=>({lng:12.5,lat:41.9}),getZoom:()=>zoom,getBearing:()=>23,getPitch:()=>pitch,stop(){stops++;},jumpTo(camera){restores.push(camera);}};
 const nav=createPreviewNavigation({scope,translate:()=> 'Torna alla mappa'});
 let cancelTransit=0,cancelWalking=0;
 nav.mount('transport',map,element());
 nav.begin('transport',map,()=>{cancelTransit++;nav.finish('transport');});
 pitch=0;zoom=17;
 nav.begin('walking',map,()=>{cancelWalking++;nav.finish('walking');});
 nav.finish('walking');assert.equal(restores.length,0,'remaining transit keeps the original camera');
 nav.begin('walking',map,()=>{cancelWalking++;nav.finish('walking');});
 nav.exit();assert.equal(cancelTransit,1);assert.equal(cancelWalking,1);assert.equal(stops,1);
 assert.equal(restores.length,1);assert.equal(restores[0].pitch,46);assert.equal(restores[0].zoom,14);assert.equal(restores[0].bearing,23);
 nav.exit();assert.equal(restores.length,1,'exit is idempotent');
 const views=[];const flat={...map,jumpTo:undefined,setView:(center,z)=>views.push([center,z])};
 nav.begin('transport',flat,()=>nav.finish('transport'));nav.exit();assert.equal(views.length,1,'2D stays 2D');
 nav.begin('walking',map,()=>{cancelWalking++;nav.finish('walking');});scope.dispose();assert.equal(cancelWalking,2);assert.equal(host.children.length,0);
 console.log('PASS: nested cameras, reachable exit, owner cancellation, 2D and disposal');
})().catch(error=>{console.error(error);process.exitCode=1;});
