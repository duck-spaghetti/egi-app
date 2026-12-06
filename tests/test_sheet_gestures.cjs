/** Exercise the first-scroll transition without a live browser listener. */
const assert=require('node:assert/strict');
const {environment,element}=require('./module_fixture.cjs');

(async()=>{
 const {bindSheetGestures}=await environment().load('pages/sheet-gestures.js');
 const panel=element(),handle=element('button'),body=element(),header=element(),control=element('button');
 panel.append(handle,body);body.append(header,control);
 control.closest=()=>control;
 let enabled=true;
 bindSheetGestures({panel,handle,body,header,expandOnScroll:()=>enabled,
  scope:{signal:new AbortController().signal,own(){}}});
 const expanded=()=>panel.classList.contains('detail-expanded');
 const wheel=(deltaX,deltaY,target=body,ctrlKey=false)=>{
  let canceled=false;
  panel.dispatch('wheel',{target,deltaX,deltaY,ctrlKey,preventDefault(){canceled=true;}});
  return canceled;
 };
 assert(!wheel(90,20),'horizontal trackpad motion does not expand the sheet');
 assert(!wheel(0,-50),'scrolling toward the top does not expand the sheet');
 assert(!wheel(0,50,body,true),'pinch-to-zoom is left to the browser');
 assert(!wheel(0,50,control),'wheel over a control does not trigger expansion');
 assert(!expanded());
 assert(wheel(0,50),'first wheel is consumed by expansion');
 assert(expanded());
 assert.equal(handle.getAttribute('aria-expanded'),'true');
 assert.equal(body.scrollTop,0);
 assert(!wheel(0,50),'subsequent vertical scroll is native');
 assert(!wheel(0,-50),'reverse wheel retains native behavior');
 assert(header.classList.contains('service-actions-restored'),'reverse at top restores the actions');
 body.scrollTop=80;
 handle.dispatch('keydown',{key:'Home',preventDefault(){}});
 assert(!expanded());
 assert.equal(body.scrollTop,0);
 assert.equal(handle.getAttribute('aria-expanded'),'false');

 panel.dispatch('touchstart',{target:body,touches:[{clientX:30,clientY:120}]});
 let canceled=false;
 panel.dispatch('touchmove',{target:body,touches:[{clientX:31,clientY:100}],cancelable:true,
  preventDefault(){canceled=true;}});
 assert(canceled&&expanded(),'an upwards touch swipe expands before scrolling');
 handle.dispatch('keydown',{key:'Home',preventDefault(){}});
 enabled=false;
 assert(!wheel(0,50));
 assert(!expanded(),'other sheet variants retain their wheel behavior');
 console.log('PASS: narrow service wheel/touch expansion, native follow-up scroll, and collapse reset');
})().catch(error=>{console.error(error);process.exitCode=1;});
