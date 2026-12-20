/** Single activation opens the grounded pin's preview without a second floating card. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {createPlaceMarker,layoutPlaceNames}=await environment().load('features/map/place-markers.js');
 const actions=[],choose=[];
 const site={name:'Luogo',compactName:'Luogo',label:'Luogo: 2 servizi',html:'<span class="place-dot"></span>',statuses:[{label:'Da verificare'}],categories:[{color:'#7c5e1a'}],choose:()=>({items:[1,2]})};
 const view=createPlaceMarker({onExpand:value=>actions.push(value),onChoose:payload=>choose.push(payload)});
 view.update(site);view.expanded(false);assert.equal(view.el.querySelectorAll('.place-stem').length,0);
 view.dot.focus();assert.equal(choose.length,0,'focus alone never opens content');view.dot.click();assert.equal(actions.length,1);assert.deepEqual(choose,[{items:[1,2]}]);
 view.expanded(true);assert.equal(view.dot.getAttribute('aria-expanded'),'true');assert.equal(view.el.dataset.selected,'true');assert.match(view.dot.getAttribute('aria-label'),/Da verificare/);
 assert.equal(view.el.querySelectorAll('.place-card').length,0,'no obsolete floating card');assert.equal(view.el.querySelectorAll('.place-ground').length,0,'selection does not invent a displaced ground foot');
 const entries=Array.from({length:6},(_,i)=>{const v=createPlaceMarker({onExpand(){},onChoose(){}});v.update({...site,name:'Luogo '+i});v.expanded(false);return {key:String(i),point:{x:200+i,y:200},site,view:v,expanded:false};});
 layoutPlaceNames(entries,{width:500,height:400,zoom:17});assert(entries.some(e=>e.view.name.hidden),'density suppresses names while retaining every source button');
 layoutPlaceNames(entries,{width:500,height:400,zoom:14});assert(entries.every(e=>e.view.name.hidden));
 entries[0].expanded=true;entries[0].view.expanded(true);layoutPlaceNames(entries,{width:500,height:400,zoom:14});assert(!entries[0].view.name.hidden,'selected name stays available at overview zoom');
 assert.equal(entries[0].view.name.style.top,'34px','selected name sits below the exact ground foot');
 view.el.dispatch('keydown',{key:'Escape'});assert.equal(actions.at(-1),false);
 const {siteMarkers}=await environment().load('features/map/pins.js');
 const a={id:'a',title:'Representative',latitude:41.9,longitude:12.5},b={...a,id:'b',title:'Selected sibling'};
 const [selected]=siteMarkers([a],{sites:{groups:list=>[list],siblings:()=>[a,b]},selectedId:'b',describe:p=>({title:p.title,category:{slug:'test',label:'Test'},status:{label:p.id==='b'?'Selected closed':'Other open'}})});
 view.update(selected);assert.match(view.dot.getAttribute('aria-label'),/Selected closed/);assert.doesNotMatch(view.dot.getAttribute('aria-label'),/Other open/);
 assert.equal(selected.choose().items.length,2,'filtered-out sibling remains available in the bottom chooser');
 console.log('PASS: grounded pin selection, one-click preview, keyboard dismissal, dense names and selected sibling status');
})().catch(error=>{console.error(error);process.exitCode=1;});
