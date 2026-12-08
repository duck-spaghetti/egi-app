/** Exercise the first-scroll transition without a live browser listener. */
const assert=require('node:assert/strict');
const {environment,element}=require('./module_fixture.cjs');

(async()=>{
 const {bindSheetGestures}=await environment().load('pages/sheet-gestures.js');
 const panel=element(),handle=element('button'),body=element(),header=element(),control=element('button');
 panel.append(handle,body);body.append(header,control);
 let enabled=true,hidden=true;
 bindSheetGestures({panel,handle,body,header,expandOnScroll:()=>enabled,hasMoreContent:()=>hidden,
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
 assert(!expanded());
 assert(wheel(0,50,control),'first wheel over a quick action expands the sheet');
 assert(expanded());
 assert.equal(handle.getAttribute('aria-expanded'),'true');
 assert.equal(body.scrollTop,0);
 assert(!wheel(0,50),'subsequent vertical scroll is native');
 assert(!wheel(0,-50),'reverse wheel retains native behavior');
 body.scrollTop=80;
 handle.dispatch('keydown',{key:'Home',preventDefault(){}});
 assert(!expanded());
 assert.equal(body.scrollTop,0);
 assert.equal(handle.getAttribute('aria-expanded'),'false');

 panel.dispatch('touchstart',{target:control,touches:[{clientX:30,clientY:120}]});
 let canceled=false;
 panel.dispatch('touchmove',{target:control,touches:[{clientX:31,clientY:100}],cancelable:true,
  preventDefault(){canceled=true;}});
 assert(canceled&&expanded(),'an upwards touch swipe expands before scrolling');
 handle.dispatch('keydown',{key:'Home',preventDefault(){}});
 hidden=false;
 assert(!wheel(0,50),'short or fully consumed content does not auto-expand');
 panel.dispatch('touchstart',{target:control,touches:[{clientX:30,clientY:120}]});
 panel.dispatch('touchmove',{target:control,touches:[{clientX:30,clientY:90}],cancelable:true,preventDefault(){throw Error('short content must keep native touch behavior');}});
 assert(!expanded());
 hidden=true;panel.dispatch('touchstart',{target:control,touches:[{clientX:30,clientY:120}]});hidden=false;
 panel.dispatch('touchmove',{target:control,touches:[{clientX:30,clientY:90}],cancelable:true,preventDefault(){throw Error('async content shrink must not trigger expansion');}});
 assert(!expanded(),'content is rechecked when the swipe crosses its threshold');
 panel.dispatch('touchstart',{target:control,touches:[{clientX:30,clientY:120}]});hidden=true;
 let growthCanceled=false;panel.dispatch('touchmove',{target:control,touches:[{clientX:30,clientY:90}],cancelable:true,preventDefault(){growthCanceled=true;}});
 assert(expanded()&&growthCanceled,'newly arrived content is considered at the touch threshold');
 handle.dispatch('keydown',{key:'Home',preventDefault(){}});hidden=false;
 handle.dispatch('keydown',{key:'End',preventDefault(){}});assert(expanded(),'explicit expansion remains available when content fits');
 handle.dispatch('keydown',{key:'Home',preventDefault(){}});hidden=true;
 enabled=false;
 assert(!wheel(0,50));
 assert(!expanded(),'other sheet variants retain their wheel behavior');
 console.log('PASS: narrow service wheel/touch expansion, native follow-up scroll, and collapse reset');
})().catch(error=>{console.error(error);process.exitCode=1;});
