/** Shared dot interaction and collision rules preserve access when labels cannot fit. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {createPlaceMarker,layoutPlaceNames}=await environment().load('features/map/place-markers.js');
 const actions=[],choose=[],t=(k,p,f)=>f;
 const site={name:'Luogo',compactName:'Luogo',label:'Luogo: 2 servizi',html:'<span class="place-dot"></span>',statuses:[{kind:'unknown',label:'Da verificare'}],choose:()=>({items:[1,2]})};
 const view=createPlaceMarker({translate:t,onExpand:value=>actions.push(value),onChoose:payload=>choose.push(payload)});
 view.update(site);view.expanded(false);assert(view.card.hidden);
 view.dot.click();assert.equal(actions.length,1);assert.equal(choose.length,0,'dot only expands');
 view.expanded(true);assert.equal(view.dot.getAttribute('aria-expanded'),'true');assert(!view.card.hidden);
 view.card.click();assert.deepEqual(choose,[{items:[1,2]}]);
 assert.match(view.card.getAttribute('aria-label'),/Da verificare/);
 view.el.dispatch('keydown',{key:'Escape'});assert.equal(actions.at(-1),false);
 const entries=Array.from({length:6},(_,i)=>{const v=createPlaceMarker({translate:t,onExpand(){},onChoose(){}});v.update({...site,name:'Luogo '+i});v.expanded(false);return {key:String(i),point:{x:200+i,y:200},site,view:v,expanded:false};});
 layoutPlaceNames(entries,{width:500,height:400,zoom:17});assert(entries.some(e=>e.view.name.hidden),'density suppresses names while retaining all dot buttons');
 assert.equal(entries.length,6);assert(entries.every(e=>e.view.dot.getAttribute('aria-label')));
 layoutPlaceNames(entries,{width:500,height:400,zoom:14});assert(entries.every(e=>e.view.name.hidden));
 entries[0].expanded=true;entries[0].view.expanded(true);entries[0].point={x:490,y:395};
 layoutPlaceNames(entries,{width:500,height:400,zoom:17});assert(!entries[0].view.card.hidden,'selected card stays available at an edge');
 const edge=entries[0],pan=[];
 edge.view.expanded(false);edge.view.expanded(true);
 layoutPlaceNames([edge],{width:500,height:400,zoom:17,panBy:offset=>pan.push(offset)});
 assert.equal(edge.view.el.dataset.side,'left','edge pill opens toward available space');assert(pan.length,'reveal pans only if the concentric pill would be clipped');
 const pillHeight=parseFloat(edge.view.pill.style.height),pillTop=parseFloat(edge.view.pill.style.top);
 assert.equal(pillTop+pillHeight/2,22,'pill end and source dot share one centre even on first activation');
 const mobile=entries[0];mobile.point={x:195,y:422};mobile.view.expanded(false);mobile.view.expanded(true);
 layoutPlaceNames([mobile],{width:390,height:844,zoom:17});
 const top=parseFloat(mobile.view.card.style.top),height=parseFloat(mobile.view.pill.style.height);assert.equal(top+height/2,22,'card and dot stay vertically aligned');
 const {siteMarkers}=await environment().load('features/map/pins.js');
 const representative={id:'a',title:'Representative',latitude:41.9,longitude:12.5},sibling={...representative,id:'b',title:'Selected sibling'};
 const [selected]=siteMarkers([representative],{sites:{groups:list=>[list],siblings:()=>[representative,sibling]},selectedId:'b',describe:p=>({title:p.title,category:{slug:'test',label:'Test'},kind:p.id==='b'?'Selected type':'Other type',status:{kind:p.id==='b'?'closed':'open',label:p.id==='b'?'Closed selected':'Open other'}})});
 view.update(selected);assert(view.card.innerHTML.includes('Selected type'));assert(view.card.innerHTML.includes('Closed selected'));assert(!view.card.innerHTML.includes('Other type'));assert(!view.card.innerHTML.includes('Open other'));
 assert.equal(selected.name,'Representative','selected service details do not replace the place name');
 assert.equal(selected.choose().items.length,2,'filtered-out sibling remains available in the sheet');
 const styles={};view.el.style.setProperty=(name,value)=>styles[name]=value;
 for(const height of [75,103]){
  view.update({...site,name:'Name '+height,categories:[{color:'#7c5e1a'}]});view.card.offsetHeight=height;
  view.expanded(false);view.expanded(true);layoutPlaceNames([{key:'fixed',point:{x:250,y:200},view,expanded:true}],{width:800,height:600,zoom:17});
  assert.equal(styles['--place-expanded-size'],'44px','text height never changes coloured circle diameter');
  assert.equal(parseFloat(view.pill.style.top)+parseFloat(view.pill.style.height)/2,22,'surround shares the circle centre');
  assert.equal(styles['--place-name-ink'],'#7c5e1a');
 }
 view.update({...site,categories:[{color:'#f00'},{color:'#00f'}]});assert.equal(styles['--place-name-ink'],'#17252c');
 console.log('PASS: shared dot/card two-stage selection, accessibility, escape, dense labels and bounded card');
})().catch(e=>{console.error(e);process.exitCode=1;});
