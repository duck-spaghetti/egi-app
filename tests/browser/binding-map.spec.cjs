/** Exercise production Map composition with explicit synthetic service/location contracts. */
const {test,expect}=require('@playwright/test');
/* global window, document, navigator */
const prep='00000000-0000-0000-0000-000000000099',contextKey='trial/'+prep;
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const snapshot={schema_version:1,row_schema_version:1,context_key:contextKey,catalogue_revision:'binding-map-fixture',mode:'trial',access_scope:'local',preparation_id:prep};
const offer=code=>({code,label:code==='P'?'Pasti pronti':'Generi alimentari',category:'cibo'});
const facts=(code,phone,start)=>({prestations:[offer(code)],contacts:[{channel:'phone',value:phone}],conditions:[],costs:[],directions:'Ingresso '+code,schedules:[{scope:'service',intervals:[{weekday:1,start,end:'12:00'}]}]});
const place=(binding,site,address,code)=>({binding_id:id(binding),id:id(site),site_id:id(site),site_namespace:'canonical',address,geometry:{type:'Point',coordinates:site===21?[12.49,41.9]:[12.51,41.91]},filter_facts:{prestations:[offer(code)],access:[]},actions:[{key:'open_community',available:true,label:'Apri in Community',href:'/community/preparazioni/'+prep+'?item='+id(1)+'&binding='+id(binding)}]});
const rows=[{...snapshot,id:id(1),item_id:id(1),item_version_id:id(51),name:'Service A',categories:['cibo'],site_count:2,places:[place(11,21,'Via X','P'),place(12,22,'Via Y','Q')],display_fields:{delivery_mode:'in_person',primary_category_code:'cibo'},actions:[{key:'report_error',available:true,label:'Segnala un errore',href:'/community/preparazioni/'+prep+'/segnalazioni/nuova?item='+id(1)+'&version='+id(51)}]},
 {...snapshot,id:id(2),item_id:id(2),item_version_id:id(52),name:'Service B',categories:['cibo'],site_count:1,places:[place(13,21,'Via X','P')],display_fields:{delivery_mode:'in_person',primary_category_code:'cibo'}}];
async function fixture(page,{extraContacts=false,extraRefinements=false,denseMarkers=false,markerCount=0,richHours=false}={}){
 const projected=extraRefinements?rows.map(row=>({...row,name:row.id===id(1)?'Alpha':'Beta',refinement:{conditions:[],costs:[],schedules:[]},places:row.places.map((place,index)=>({...place,refinement:row.id===id(1)?{conditions:[{type:'audience',text:index?'Minori':'Adulti',scope:'service'}],costs:[{state:index?'paid':'free',scope:'service'}],schedules:index?[]:[{scope:'service',intervals:[{weekday:1,start:'09:00',end:'12:00'}]}]}:{conditions:[],costs:[],schedules:[]}}))})):rows;
 const markerRows=markerCount?Array.from({length:markerCount},(_,i)=>({...projected[0],id:id(101+i),item_id:id(101+i),site_count:1,places:[{...projected[0].places[0],binding_id:id(301+i),id:id(201+i),site_id:id(201+i),address:'Sede '+i,geometry:{type:'Point',coordinates:[12.49,41.9]}}]})):projected;
 const dataRows=markerRows.map(row=>({...row,places:row.places.map(place=>denseMarkers?{...place,geometry:{type:'Point',coordinates:[12.49+(['nearby','separable'].includes(denseMarkers)&&place.site_id===id(22)?denseMarkers==='separable'?.0002:.00002:0),41.9]}}:place)}));
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://**/*',route=>route.abort());
 await page.route(/\/map\?/,async route=>{
  const native=new URL(route.request().url());native.searchParams.set('catalogue','trial/8e422457-e35e-5a8e-a7a2-5d885877933d');
  const response=await route.fetch({url:native.href});let html=await response.text();
  html=html.replace(/localCatalogue: [^\n]+/,`localCatalogue: ${JSON.stringify({schema_version:1,protocol:'context.v1',enabled:true,items:[{...snapshot,label:'Binding fixture',available:true}],selected_context_key:contextKey,local_token:'fixture'})},`);
  html=html.replace(/localLayers: true,/,'localLayers: false,');
  await route.fulfill({response,body:html});
 });
 await page.route('**/api/community/catalogo**',async route=>{
  const url=new URL(route.request().url()),parent=dataRows.find(row=>url.pathname.endsWith('/'+row.id));
  if(url.pathname.endsWith('/tassonomia'))return route.fulfill({json:{...snapshot,vocabulary:{categories:[{code:'cibo',label:'Cibo',color:'#c60'}],concepts:[{key:'P',code:'P',category:'cibo',label:'Pasti pronti'},{key:'Q',code:'Q',category:'cibo',label:'Generi alimentari'}]}}});
  if(parent){const sites=parent.places.map((p,i)=>({...p,inherited_keys:[],effective:facts(p.filter_facts.prestations[0].code,'+39060000'+(i+1),i?'11:00':'09:00')}));
   if(richHours)for(const site of sites){site.effective.schedules=[{scope:'service',text:'Colazione da Lunedì a Sabato 8:30-10:00',intervals:[1,2,3,4,5,6].map(weekday=>({weekday,start:'08:30',end:'10:00'}))}];site.effective.costs=[{state:'free',scope:'unknown',text:'Publisher gratuito:true; applicability/conditions unresolved'}];}
   if(richHours==='literal')for(const site of sites)site.effective.schedules=[1,2,3,4,5].flatMap(weekday=>[['09:00','12:00'],['13:00','16:00']].map(([start,end])=>({scope:'service',text:['lun','mar','mer','gio','ven'][weekday-1]+': '+start+'–'+end,intervals:[{weekday,start,end}]})));
   if(extraContacts)sites[0].effective.contacts.push({channel:'phone',value:'+3906123456'},{channel:'email',value:'office@example.org'},{channel:'website',value:'https://example.org'});
   return route.fulfill({json:{...snapshot,item:parent,details:{description:'Parent description',prestations:[offer('P')],contacts:[],schedules:[],conditions:[],costs:[]},site_context:{common:{},sites}}});}
  return route.fulfill({json:{...snapshot,items:dataRows,result_counts:{services_total:dataRows.length},coverage:{total:dataRows.length,offset:0,limit:200,next_offset:null,complete:true}}});
 });
 await page.addInitScript(()=>Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.lastSharedUrl=data.url;}}));
 return errors;
}
function path(view='2d',extra=''){return '/map?lang=it&vista='+view+'&catalogue='+encodeURIComponent(contextKey)+extra;}
for(const view of ['2d','3d'])test('three association cards, exact sheet, counted filters and share round trip '+view,async({page})=>{
 const errors=await fixture(page);await page.goto(path(view));
 await expect(page.locator('#list-count')).toHaveText('3');await page.locator('#view-toggle').click();
 await expect(page.locator('#poi-list .poi-item')).toHaveCount(3);
 await page.locator('#list-categories [data-need="cibo"]').click();
 await expect(page.locator('#list-offers [data-browse-offer=""]')).toHaveAccessibleName('Tutte: 3 servizi');
 await expect(page.locator('#list-offers [data-browse-offer="P"]')).toHaveAccessibleName('Pasti pronti: 2 servizi');
 await page.locator('#list-offers [data-browse-offer="Q"]').click();await expect(page.locator('#list-count')).toHaveText('1');
 await page.locator('#poi-list .poi-item').click();
 await expect(page.locator('#detail-top')).toContainText('Via Y');await expect(page.locator('#sec-orari')).toContainText('11:00–12:00');
 await expect(page.locator('#sec-contatti')).toContainText('+390600002');
 await expect(page.locator('#sheet-detail .service-site-selector')).toHaveCount(0);
 await expect(page.locator('#sheet-detail .service-site-attribution')).toHaveCount(0);
 await expect(page.locator('#sec-info')).toHaveCount(1);
 await expect(page.getByRole('button',{name:'Segnala un errore',exact:true})).toHaveAttribute('aria-haspopup','dialog');
 await page.getByRole('button',{name:'Condividi la scheda',exact:true}).click();
 const shared=await page.evaluate(()=>window.lastSharedUrl);expect(new URL(shared).searchParams.get('binding')).toBe(id(12));expect(new URL(shared).searchParams.get('servizio')).toBe(id(1));
 await page.goto(shared);await expect(page.locator('#detail-top')).toContainText('Via Y');
 await page.goto(path(view,'&servizio='+id(1)));await expect(page.locator('#sheet-detail .poi-item')).toHaveCount(2);
 await page.goto(path(view,'&servizio='+id(1)+'&binding='+id(13)));
 await expect(page.locator('#toast')).toContainText('non disponibile');await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);
 expect(errors).toEqual([]);
});
for(const [width,height,zoom,language] of [[629,662,100,'it'],[390,844,100,'it'],[320,568,200,'it'],[390,844,100,'ar'],[1366,900,100,'it']])test('wrapping readable counted choices '+width+' '+zoom+' '+language,async({page},info)=>{
 const errors=await fixture(page);await page.setViewportSize({width,height});
 if(zoom===200)await page.addInitScript(()=>window.localStorage.setItem('egi-text-zoom','200'));
 await page.goto(path().replace('lang=it','lang='+language));await expect(page.locator('#list-count')).toHaveText('3');
 await page.locator('#view-toggle').click();await page.locator('#view-toggle').press('End');await page.locator('#list-categories [data-need="cibo"]').click();
 const boxes=await page.locator('#list-offers .offer-chip').evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width};}));
 expect(boxes).toHaveLength(3);for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];expect(Math.max(0,Math.min(a.right,b.right)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y))).toBe(0);}
 const contrast=await page.locator('#list-offers .offer-chip').evaluateAll(nodes=>nodes.map(node=>{const light=color=>{const c=color.match(/[0-9.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return c[0]*.2126+c[1]*.7152+c[2]*.0722;};const style=window.getComputedStyle(node),a=light(style.backgroundColor),b=light(window.getComputedStyle(node.querySelector('.offer-label')).color);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}));expect(contrast.every(value=>value>=4.5)).toBe(true);
 await expect(page.locator('#list-offers .offer-chip').nth(1)).toContainText('Pasti pronti - 2');
 expect(await page.locator('#list-offers').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
 await page.locator('#list-offers .offer-chip').first().focus();await page.keyboard.press('Tab');await expect(page.locator('#list-offers [data-browse-offer="P"]')).toBeFocused();
 await page.screenshot({path:info.outputPath('choices.png')});expect(errors).toEqual([]);
});

test('real Rome inventory and Antelao/SERD detail remain coherent',async({page},info)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.route('https://**/*',route=>route.abort());
 const native='trial/8e422457-e35e-5a8e-a7a2-5d885877933d';await page.goto('/map?lang=it&vista=3d&catalogue='+encodeURIComponent(native));
 await expect(page.locator('#list-count')).toHaveText('1785',{timeout:30000});
 const response=await page.request.get('/api/community/contesti'),envelope=await response.json();const selected=envelope.items.find(row=>row.context_key===native);
 const snapshotKeys=['schema_version','row_schema_version','context_key','catalogue_revision','mode','access_scope','preparation_id','preparation_revision','vocabulary_revision','geography_revision'];
 const headers={'X-EGI-Local-Catalogue':native,'X-EGI-Catalogue-Snapshot':JSON.stringify(Object.fromEntries(snapshotKeys.filter(key=>key in selected).map(key=>[key,selected[key]])))};
 const rows=[];let offset=0;
 while(offset!==null){const response=await page.request.get('/api/community/catalogo?limit=200&offset='+offset,{headers});expect(response.ok()).toBe(true);const value=await response.json();rows.push(...value.items);offset=value.coverage.next_offset;}
 const bindings=new Set(rows.flatMap(row=>(row.places||[]).filter(place=>place.binding_id).map(place=>JSON.stringify([row.id,place.binding_id]))));
 const unlocated=rows.filter(row=>!row.places?.some(place=>place.binding_id));
 expect(rows).toHaveLength(1785);expect(bindings.size).toBe(1688);expect(unlocated).toHaveLength(97);expect(bindings.size+unlocated.length).toBe(1785);
 await page.locator('#view-toggle').click();await expect(page.locator('#poi-list .poi-item')).toHaveCount(1785);
 await page.locator('#view-toggle').press('End');await page.locator('#browse-collapse').click();
 await page.locator('#list-view').evaluate(node=>node.scrollTo({top:node.clientHeight*2}));await expect(page.locator('#list-back-top')).toBeVisible();await page.locator('#list-back-top').click();await expect.poll(()=>page.locator('#list-view').evaluate(node=>node.scrollTop)).toBe(0);
 await expect(page.locator('#list-count')).toHaveText('1785');
 await page.locator('#service-query').fill('Antelao');await expect(page.locator('#list-count')).toHaveText('1');await page.locator('#poi-list .poi-item').click();
 await expect(page.locator('#sec-orari')).toContainText('18:00–19:30');await expect(page.locator('#detail-top')).toContainText('A.A. Alcolisti Anonimi APS');
 await expect(page.locator('#sheet-detail .service-site-selector')).toHaveCount(0);await expect(page.locator('#sec-info')).toHaveCount(1);
 await expect(page.getByRole('button',{name:'Segnala un errore',exact:true})).toBeVisible();await page.screenshot({path:info.outputPath('antelao.png')});
 await page.locator('#sheet-detail [data-close]').click();await page.locator('#service-query').fill('Riari');await expect(page.locator('#list-count')).toHaveText('1');await page.locator('#poi-list .poi-item').click();
 await expect(page.locator('#detail-top .service-organizers')).toHaveCount(0);await expect(page.locator('#sec-orari')).toContainText('Orari non indicati');await expect(page.locator('#sheet-detail .service-site-selector')).toHaveCount(0);
 await page.screenshot({path:info.outputPath('serd.png')});expect(errors).toEqual([]);
 await info.attach('rome-inventory',{body:JSON.stringify({source_rows:rows.length,bindings:bindings.size,zero_binding_cards:unlocated.length,cards:1785,catalogue_revision:selected.catalogue_revision}),contentType:'application/json'});
});

test('a delayed parent response cannot replace a newer selected binding',async({page})=>{
 const errors=await fixture(page);let release,waiting=0;
 const gate=new Promise(resolve=>{release=resolve;});
 await page.route(new RegExp('/api/community/catalogo/'+id(1)+'\\?'),async route=>{waiting++;await gate;await route.fallback();});
 await page.goto(path());await expect(page.locator('#list-count')).toHaveText('3');await page.locator('#view-toggle').click();
 await page.locator('#poi-list .poi-item').filter({hasText:'Service A'}).filter({hasText:'Via Y'}).click();await expect.poll(()=>waiting).toBe(1);
 await page.locator('#sheet-detail [data-close]').click();await page.locator('#service-query').fill('Service B');await page.locator('#poi-list .poi-item').click();
 await expect(page.locator('#detail-top h2')).toHaveText('Service B');
 const finished=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/'+id(1)));release();await finished;
 await page.evaluate(()=>new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve))));
 await expect(page.locator('#detail-top h2')).toHaveText('Service B');expect(errors).toEqual([]);
});


test('full binding options retain all contacts and omit the Community shortcut',async({page})=>{
 const errors=await fixture(page,{extraContacts:true});
 await page.goto(path());await expect(page.locator('#list-count')).toHaveText('3');await page.locator('#view-toggle').click();
 await page.locator('#poi-list .poi-item').filter({hasText:'Service A'}).filter({hasText:'Via X'}).click();
 await expect(page.locator('#sec-contatti')).toContainText('office@example.org');
 await page.locator('#detail-bar [data-service-options]').click();
 const menu=page.locator('.service-options-dialog');
 await expect(menu.locator('a[href^="tel:"]')).toHaveCount(2);
 await expect(menu.locator('a[href="mailto:office@example.org"]')).toBeVisible();
 await expect(menu.locator('a[href="https://example.org"],a[href="https://example.org/"]')).toBeVisible();
 await expect(menu.locator('[data-share-service]')).toBeVisible();
 await expect(menu.locator('[data-add-to-list]')).toBeVisible();
 await expect(menu.locator('[data-favorite-quick]')).toHaveCount(1);
 await expect(menu.getByRole('button',{name:'Reclama gestione del servizio In arrivo'})).toBeDisabled();
 await expect(page.locator('.open-community')).toHaveCount(0);
 await menu.locator('[data-options-close]').click();expect(errors).toEqual([]);
});


test('refine search preserves category/query and handles unknowns on the same binding',async({page})=>{
 const errors=await fixture(page,{extraRefinements:true});await page.goto(path());await expect(page.locator('#list-count')).toHaveText('3');await page.locator('#view-toggle').click();await page.locator('#view-toggle').press('End');await page.locator('#list-categories [data-need="cibo"]').click();
 const refine=page.locator('#refinement-disclosure');await expect(refine).not.toHaveAttribute('open','');await refine.locator('summary').click();
 const cost=refine.getByRole('group',{name:'Costi',exact:true}),audience=refine.getByRole('group',{name:'Destinatari',exact:true});
 await cost.locator('input[value="paid"]').check();await expect(page.locator('#list-count')).toHaveText('1');
 await audience.locator('input[value="literal:Adulti"]').check();await expect(page.locator('#list-count')).toHaveText('0');
 await cost.getByLabel('Includi anche i non indicati').check();await audience.getByLabel('Includi anche i non indicati').check();await expect(page.locator('#list-count')).toHaveText('1');await expect(page.locator('#poi-list')).toContainText('Beta');
 await refine.locator('[data-extra-reset]').click();await expect(page.locator('#list-count')).toHaveText('3');await expect(page.locator('#list-categories [data-need="cibo"]')).toHaveAttribute('aria-pressed','true');
 await page.locator('#service-query').fill('Alpha');await expect(page.locator('#list-count')).toHaveText('2');
 await refine.locator('[data-extra-at]').fill('2026-12-21T10:00');await refine.locator('[data-extra-at]').press('Tab');await expect(page.locator('#list-count')).toHaveText('1');await expect(page.locator('#poi-list')).toContainText('Via X');
 await refine.locator('summary').click();await expect(page.locator('#refinement-active [data-extra-remove="opening"]')).toBeVisible();await page.locator('#refinement-active [data-extra-remove="opening"]').click();await expect(page.locator('#list-count')).toHaveText('2');await expect(page.locator('#service-query')).toHaveValue('Alpha');expect(errors).toEqual([]);
});

for(const [width,height,language,zoom]of [[629,662,'it',100],[320,568,'it',200],[390,844,'ar',100]])test('collapsed browse and list back-to-top '+width+' '+language,async({page},info)=>{
 const errors=await fixture(page,{extraRefinements:true});await page.setViewportSize({width,height});await page.emulateMedia({reducedMotion:'reduce'});
 if(zoom===200)await page.addInitScript(()=>window.localStorage.setItem('egi-text-zoom','200'));
 await page.goto(path().replace('lang=it','lang='+language));await expect(page.locator('#list-count')).toHaveText('3');await page.locator('#view-toggle').click();await page.locator('#view-toggle').press('End');await page.locator('#list-categories [data-need="cibo"]').click();
 await page.locator('#refinement-disclosure summary').click();await page.locator('[data-extra-axis="costs"][value="free"]').check();await expect(page.locator('#list-count')).toHaveText('1');
 await page.locator('#browse-collapse').click();await expect(page.locator('#browse-collapse')).toHaveAttribute('aria-expanded','false');await expect(page.locator('#list-categories')).toBeHidden();await expect(page.locator('#refinement-active [data-extra-remove="costs"]')).toBeVisible();await expect(page.locator('#browse-current [data-compact-need="cibo"]')).toBeVisible();
 await page.locator('#refinement-active [data-extra-remove="costs"]').click();await expect(page.locator('#list-count')).toHaveText('3');
 await page.locator('#browse-current [data-compact-need="cibo"]').click();await expect(page.locator('#list-count')).toHaveText('3');
 await page.screenshot({path:info.outputPath('collapsed.png')});
 // Synthetic long content checks geometry without changing model state or retained data.
 await page.locator('#poi-list').evaluate(node=>{const originals=[...node.children];for(let i=0;i<80;i++)for(const child of originals)node.appendChild(child.cloneNode(true));});
 await page.locator('#list-view').evaluate(node=>node.scrollTo({top:node.clientHeight*2}));await expect(page.locator('#list-back-top')).toBeVisible();
 const query=await page.locator('#service-query').inputValue(),count=await page.locator('#list-count').innerText();await page.locator('#list-back-top').click();await expect.poll(()=>page.locator('#list-view').evaluate(node=>node.scrollTop)).toBe(0);await expect(page.locator('#service-query')).toHaveValue(query);await expect(page.locator('#list-count')).toHaveText(count);await expect(page.locator('#list-title')).toBeFocused();expect(errors).toEqual([]);
});

test('same-page renderer round trips keep the exact binding and useful camera',async({page})=>{
 const errors=await fixture(page,{extraRefinements:true});
 await page.addInitScript(()=>{
  window.__documentIdentity=Math.random();
  void import('/static/vendor/maplibre-gl-6.19.0/maplibre-gl.mjs').then(engine=>{const original=engine.Map.prototype.on;engine.Map.prototype.on=function(...args){window.__actualGL=this;return original.apply(this,args);};});
  let leaflet;Object.defineProperty(window,'L',{configurable:true,get:()=>leaflet,set(value){leaflet=value;const initialize=value.Map.prototype.initialize;value.Map.prototype.initialize=function(...args){window.__actualLeaflet=this;return initialize.apply(this,args);};}});
 });
 await page.goto(path('3d'));await expect(page.locator('#list-count')).toHaveText('3');await expect(page.locator('#map .maplibregl-canvas')).toHaveCount(1);
 const identity=await page.evaluate(()=>window.__documentIdentity);await page.locator('#view-toggle').click();await page.locator('#service-query').fill('Alpha');await expect(page.locator('#list-count')).toHaveText('2');await page.locator('#list-categories [data-need="cibo"]').click();await page.locator('#list-offers [data-browse-offer="Q"]').click();await expect(page.locator('#list-count')).toHaveText('1');await page.locator('#poi-list .poi-item').click();await expect(page.locator('#detail-top')).toContainText('Via Y');
 await expect(page.locator('#sec-orari')).toContainText('11:00–12:00');
 await page.evaluate(()=>{window.__actualGL.stop();window.__actualGL.jumpTo({center:[12.49,41.9],zoom:17.5,bearing:37,pitch:55});});
 const menu=async()=>{await page.locator('#detail-bar [data-service-options]').click();await page.locator('.service-options-dialog [data-map-menu]').click();await page.locator('#map-renderer-switch').click();};
 await menu();await expect(page.locator('#map')).toHaveClass(/leaflet-container/);await expect(page.locator('#map .maplibregl-canvas')).toHaveCount(0);await expect(page.locator('#sheet-detail')).toHaveClass(/shown/);await expect(page.locator('#detail-top')).toContainText('Via Y');await expect(page.locator('#list-count')).toHaveText('1');
 const light=await page.evaluate(()=>({center:window.__actualLeaflet.getCenter(),zoom:window.__actualLeaflet.getZoom()}));expect(light.center.lat).toBeCloseTo(41.9,5);expect(light.center.lng).toBeCloseTo(12.49,5);expect(light.zoom).toBeCloseTo(18.5,1);
 await menu();await expect(page.locator('#map .maplibregl-canvas')).toHaveCount(1);expect(await page.locator('#map').getAttribute('class')).not.toContain('leaflet-container');
 const full=await page.evaluate(()=>({center:window.__actualGL.getCenter(),zoom:window.__actualGL.getZoom(),bearing:window.__actualGL.getBearing(),pitch:window.__actualGL.getPitch(),identity:window.__documentIdentity}));expect(full.identity).toBe(identity);expect(full.center.lat).toBeCloseTo(light.center.lat,5);expect(full.zoom).toBeCloseTo(17.5,1);expect(full.bearing).toBeCloseTo(37,1);expect(full.pitch).toBeCloseTo(55,1);await expect(page.locator('#service-query')).toHaveValue('Alpha');await expect(page.locator('#detail-top')).toContainText('Via Y');
 await menu();await expect(page.locator('#map')).toHaveClass(/leaflet-container/);await menu();await expect(page.locator('#map .maplibregl-canvas')).toHaveCount(1);expect(await page.evaluate(()=>window.__documentIdentity)).toBe(identity);expect(errors).toEqual([]);
});

test('direct lightweight entry does not fetch GL libraries',async({page})=>{
 const assets=[];await fixture(page);page.on('request',request=>assets.push(request.url()));await page.goto(path('2d'));await expect(page.locator('#list-count')).toHaveText('3');await expect(page.locator('#map')).toHaveClass(/leaflet-container/);
 expect(assets.filter(url=>url.includes('/vendor/maplibre')||url.includes('/vendor/pmtiles'))).toEqual([]);
});

test('failed complete-map startup exposes a working lightweight recovery',async({page})=>{
 const errors=await fixture(page);await page.route('**/vendor/maplibre-gl-6.19.0/maplibre-gl.mjs',route=>route.abort());await page.goto(path('3d'));
 await expect(page.locator('#list-count')).toHaveText('3');await expect(page.locator('#map-engine-status')).toBeVisible();await page.locator('#map-engine-recover').click();await expect(page.locator('#map')).toHaveClass(/leaflet-container/);await expect(page.locator('#map-engine-status')).toBeHidden();await expect(page.locator('#list-count')).toHaveText('3');expect(errors).toEqual([]);
});

for(const [width,height,language,zoom,motion]of [[1046,741,'it',100,'no-preference'],[373,741,'it',100,'reduce'],[320,662,'it',200,'reduce'],[390,844,'ar',100,'reduce']])test('responsive camera pills and delayed compass '+width+' '+language,async({page},info)=>{
 const errors=await fixture(page);await page.setViewportSize({width,height});await page.emulateMedia({reducedMotion:motion});
 await page.addInitScript(()=>{void import('/static/vendor/maplibre-gl-6.19.0/maplibre-gl.mjs').then(engine=>{const original=engine.Map.prototype.on;engine.Map.prototype.on=function(...args){window.__actualGL=this;return original.apply(this,args);};});});
 if(zoom===200)await page.addInitScript(()=>window.localStorage.setItem('egi-text-zoom','200'));
 await page.goto(path('3d').replace('lang=it','lang='+language));await expect(page.locator('#list-count')).toHaveText('3');
 const rotation=page.locator('#map-rotation-controls'),compass=page.locator('#map-bearing-compass');await expect(compass).toBeHidden();await expect(page.locator('#map-controls-toggle')).toHaveCount(0);
 if(width>=960){await expect(rotation).toBeVisible();await expect(page.locator('#map-camera-controls')).toHaveCount(0);await rotation.locator('[data-map-command="rotate_right"]').click();}
 else{await expect(rotation).toBeHidden();await expect(page.locator('#map-camera-controls')).toHaveCount(0);await page.evaluate(()=>window.__actualGL.setBearing(30));}
 await expect.poll(()=>page.evaluate(()=>Math.round(window.__actualGL.getBearing()))).toBe(30);await expect(compass).toBeVisible();await expect(compass.locator('.compass-heading')).toHaveText('NE');
 const boxes=await page.locator('#map-bearing-compass,#view3d-toggle,.map-side-left [data-sheet="filters"] .control-icon').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};}));for(const box of boxes){expect(box.w).toBe(48);expect(box.h).toBe(48);expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.w).toBeLessThanOrEqual(width);}
 if(width>=960){const order=await page.locator('.map-side-left>[data-sheet="filters"],#view3d-toggle,#map-rotation-controls,#map-bearing-compass').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().x));for(let i=1;i<order.length;i++)expect(order[i]).toBeGreaterThan(order[i-1]);}
 else{expect(boxes[2].y).toBeLessThan(boxes[1].y);expect(boxes[1].y).toBeLessThan(boxes[0].y);}
 await page.locator('#view3d-toggle').click();await expect.poll(()=>page.evaluate(()=>Math.round(window.__actualGL.getPitch()))).toBe(0);expect(await page.evaluate(()=>Math.round(window.__actualGL.getBearing()))).toBe(30);
 await page.evaluate(()=>{const el=document.getElementById('map-bearing-compass'),times=window.__compassTimes={};window.__actualGL.on('move',()=>{if(Math.abs(window.__actualGL.getBearing())<=.5&&times.north===undefined)times.north=performance.now();});const observer=new window.MutationObserver(()=>{if(el.dataset.fading==='true'&&times.fade===undefined)times.fade=performance.now();if(el.hidden){times.hidden=performance.now();observer.disconnect();}});observer.observe(el,{attributes:true});});
 await compass.click();await expect(compass).toBeHidden();const times=await page.evaluate(()=>window.__compassTimes);expect(times.fade-times.north).toBeGreaterThanOrEqual(280);if(motion!=='reduce')expect(times.hidden-times.fade).toBeGreaterThanOrEqual(160);
 await page.screenshot({path:info.outputPath('responsive-camera.png')});expect(errors).toEqual([]);
});

for(const view of ['2d','3d'])test('map selection and GPS share one blue position and recenter target '+view,async({page})=>{
 const errors=await fixture(page);await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(()=>{
  window.__fixRequests=0;Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(success,error){window.__fixRequests++;window.__fix={success,error};}}});
  void import('/static/vendor/maplibre-gl-6.19.0/maplibre-gl.mjs').then(engine=>{const original=engine.Map.prototype.on;engine.Map.prototype.on=function(...args){window.__actualGL=this;return original.apply(this,args);};});
  let leaflet;Object.defineProperty(window,'L',{configurable:true,get:()=>leaflet,set(value){leaflet=value;const initialize=value.Map.prototype.initialize;value.Map.prototype.initialize=function(...args){window.__actualLeaflet=this;return initialize.apply(this,args);};}});
 });
 await page.goto(path(view));await expect(page.locator('#list-count')).toHaveText('3');
 await page.locator('[data-sheet="location"]').click();await page.locator('#pick-reference-location').click();await page.locator('#map').click({position:{x:400,y:200}});
 await expect(page.locator('#map .user-dot')).toHaveCount(1);await expect(page.locator('#map .reference-dot')).toHaveCount(0);await expect(page.locator('#recenter-map')).toHaveAttribute('data-centered','true');expect(await page.evaluate(()=>window.__fixRequests)).toBe(0);
 const reference=await page.locator('#reference-status').textContent();
 await page.evaluate(complete=>{const map=complete?window.__actualGL:window.__actualLeaflet;map.panBy([50,0],{duration:0,animate:false});},view==='3d');await expect(page.locator('#recenter-map')).toHaveAttribute('data-centered','false');
 await page.locator('#recenter-map').click();await expect(page.locator('#recenter-map')).toHaveAttribute('data-centered','true');await expect(page.locator('#reference-status')).toHaveText(reference);expect(await page.evaluate(()=>window.__fixRequests)).toBe(0);
 await page.reload();await expect(page.locator('#list-count')).toHaveText('3');await expect(page.locator('#map .user-dot')).toHaveCount(1);await page.locator('#recenter-map').click();await expect(page.locator('#recenter-map')).toHaveAttribute('data-centered','true');await expect(page.locator('#reference-status')).toHaveText(reference);expect(await page.evaluate(()=>window.__fixRequests)).toBe(0);
 await page.locator('[data-sheet="location"]').click();await page.locator('#geo-btn').click();await page.evaluate(()=>window.__fix.success({coords:{latitude:41.9,longitude:12.5}}));await expect(page.locator('#recenter-map')).toHaveAttribute('data-centered','true');await expect(page.locator('#map .user-dot')).toHaveCount(1);await expect(page.locator('#map .reference-dot')).toHaveCount(0);expect(await page.evaluate(()=>window.__fixRequests)).toBe(1);
 await page.locator('[data-sheet="location"]').click();await page.locator('#clear-reference').click();await expect(page.locator('#map .user-dot')).toHaveCount(0);await expect(page.locator('#recenter-map')).toHaveAttribute('data-centered','false');await page.reload();await expect(page.locator('#list-count')).toHaveText('3');await expect(page.locator('#map .user-dot')).toHaveCount(0);expect(errors).toEqual([]);
});

for(const view of ['2d','3d'])test('overlap clusters zoom and single-site groups keep special icons '+view,async({page},info)=>{
 const errors=await fixture(page);await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(complete=>{
  if(complete)void import('/static/vendor/maplibre-gl-6.19.0/maplibre-gl.mjs').then(engine=>{const original=engine.Map.prototype.on;engine.Map.prototype.on=function(...args){window.__actualGL=this;return original.apply(this,args);};});
  let leaflet;Object.defineProperty(window,'L',{configurable:true,get:()=>leaflet,set(value){leaflet=value;const initialize=value.Map.prototype.initialize;value.Map.prototype.initialize=function(...args){window.__actualLeaflet=this;return initialize.apply(this,args);};}});
 },view==='3d');
 await page.goto(path(view));await expect(page.locator('#list-count')).toHaveText('3');
 await page.locator('[data-sheet="location"]').click();await page.locator('#pick-reference-location').click();await page.locator('#map').click({position:{x:400,y:200}});
 await page.evaluate(complete=>{if(complete)window.__actualGL.jumpTo({center:[12.49,41.9],zoom:19,bearing:37,pitch:55});else window.__actualLeaflet.setView([41.9,12.49],20,{animate:false});},view==='3d');
 const site=page.locator('#map .place-target').filter({has:page.locator('.site-total')});await expect(site).toHaveCount(1);await expect(site.locator('.site-total')).toHaveText('2');await expect(site.locator('img[src$="multiple-services.svg"]')).toHaveCount(1);
 await site.click();await expect(page.locator('#sheet-detail .place-service-list [data-service-id]')).toHaveCount(2);await expect(page.locator('#sheet-detail')).toContainText('Via X');await expect(page.locator('[data-frame-group]')).toHaveCount(0);await expect(page.locator('.place-service-list .dist')).toHaveCount(2);for(const text of await page.locator('.place-service-list .dist').allTextContents())expect(text).toMatch(/(?:m|km)$/);
 await page.locator('#sheet-detail [data-close-service]').click();
 await fixture(page,{denseMarkers:'separable'});await page.goto(path(view));await expect(page.locator('#list-count')).toHaveText('3');
 await page.evaluate(complete=>{if(complete)window.__actualGL.jumpTo({center:[12.49,41.9],zoom:16,bearing:0,pitch:0});else window.__actualLeaflet.setView([41.9,12.49],16,{animate:false});},view==='3d');
 const cluster=page.locator('#map .map-card-cluster');await expect(cluster).toHaveCount(1);await expect(cluster).toHaveText('3');
 await cluster.focus();await page.keyboard.press('Enter');await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);
 await expect.poll(()=>page.evaluate(complete=>(complete?window.__actualGL:window.__actualLeaflet).getZoom(),view==='3d')).toBe(18);
 await fixture(page,{denseMarkers:'nearby'});await page.goto(path(view));await expect(page.locator('#list-count')).toHaveText('3');
 await page.evaluate(complete=>{if(complete)window.__actualGL.jumpTo({center:[12.49,41.9],zoom:16,pitch:55,bearing:37});else window.__actualLeaflet.setView([41.9,12.49],16,{animate:false});},view==='3d');await page.locator('#map .map-card-cluster').click();await expect(page.locator('#map .map-spider-member')).toHaveCount(2);expect(await page.evaluate(complete=>(complete?window.__actualGL:window.__actualLeaflet).getZoom(),view==='3d')).toBe(16);await page.keyboard.press('Escape');await page.evaluate(complete=>{const map=complete?window.__actualGL:window.__actualLeaflet;if(complete)map.jumpTo({zoom:map.getMaxZoom()});else map.setZoom(map.getMaxZoom(),{animate:false});},view==='3d');await expect(page.locator('#map .map-card-cluster')).toHaveCount(1);
 await fixture(page,{denseMarkers:true});await page.goto(path(view));await expect(page.locator('#list-count')).toHaveText('3');
 await page.evaluate(complete=>{const map=complete?window.__actualGL:window.__actualLeaflet;if(complete)map.jumpTo({center:[12.49,41.9],zoom:map.getMaxZoom(),pitch:0});else map.setView([41.9,12.49],map.getMaxZoom(),{animate:false});},view==='3d');
 await page.locator('#map .map-card-cluster').click();await expect(page.locator('#map .map-spider-member')).toHaveCount(2);await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);await page.screenshot({path:info.outputPath('maximum-zoom-fan.png')});await page.keyboard.press('Escape');await expect(page.locator('#map .map-spider-member')).toHaveCount(0);await expect(page.locator('#map .map-card-cluster')).toBeFocused();await page.keyboard.press('Enter');await expect(page.locator('#map .map-spider-member')).toHaveCount(2);
 const beforeFocus=await page.evaluate(complete=>{const c=(complete?window.__actualGL:window.__actualLeaflet).getCenter();return [c.lat,c.lng];},view==='3d'); await page.locator('#map .map-spider-member .place-target').filter({has:page.locator('.site-total')}).click();await expect(page.locator('#sheet-detail .place-service-list [data-service-id]')).toHaveCount(2);await page.locator('#sheet-detail .place-service-list [data-service-id]').first().click();await expect(page.locator('#map .map-spider-member')).toHaveCount(2);await expect.poll(()=>page.evaluate(({complete,before})=>{const c=(complete?window.__actualGL:window.__actualLeaflet).getCenter();return Math.hypot(c.lat-before[0],c.lng-before[1]);},{complete:view==='3d',before:beforeFocus})).toBeGreaterThan(.000001);await expect(page.locator('#map .map-spider-member')).toHaveCount(2);await expect(page.locator('#sheet-detail h4 .map-field-reference')).toHaveCount(0);
 const otherCenter=await page.evaluate(complete=>{const c=(complete?window.__actualGL:window.__actualLeaflet).getCenter();return [c.lat,c.lng];},view==='3d');await page.locator('#map .map-spider-member .place-target').filter({hasNot:page.locator('.site-total')}).click();await expect(page.locator('#detail-top')).toContainText('Via Y');await expect.poll(()=>page.evaluate(({complete,before})=>{const c=(complete?window.__actualGL:window.__actualLeaflet).getCenter();return Math.hypot(c.lat-before[0],c.lng-before[1]);},{complete:view==='3d',before:otherCenter})).toBeGreaterThan(.000001);await expect(page.locator('#map .map-spider-member')).toHaveCount(2);
 await expect.poll(()=>page.evaluate(complete=>(complete?window.__actualGL:window.__actualLeaflet).isMoving?.()||false,view==='3d')).toBe(false);await page.evaluate(complete=>(complete?window.__actualGL:window.__actualLeaflet).panBy([20,0],{animate:false,duration:0}),view==='3d');await expect(page.locator('#map .map-spider-member')).toHaveCount(0);
 await page.screenshot({path:info.outputPath('site-icon-and-geographic-zoom.png')});expect(errors).toEqual([]);
});


test('asynchronous GL startup failure exposes same-page lightweight recovery',async({page})=>{
 const errors=await fixture(page);await page.route('**/basemap.pmtiles',route=>route.abort());await page.goto(path('3d'));
 await expect(page.locator('#list-count')).toHaveText('3');await expect(page.locator('#map-engine-status')).toBeVisible({timeout:15000});
 await page.locator('#map-engine-recover').click();await expect(page.locator('#map')).toHaveClass(/leaflet-container/);await expect(page.locator('#map .maplibregl-canvas')).toHaveCount(0);await expect(page.locator('#list-count')).toHaveText('3');expect(errors).toEqual([]);
});

test('B whole journey retains a crowded binding through controls, location and engine changes',async({page})=>{
 const errors=await fixture(page,{denseMarkers:'nearby',extraRefinements:true});await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(()=>{
  window.__journeyIdentity=Math.random();window.__fixRequests=0;
  Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(success){window.__fixRequests++;success({coords:{latitude:41.9,longitude:12.49}});}}});
 });
 await page.goto(path('3d'));await expect(page.locator('#list-count')).toHaveText('3');const identity=await page.evaluate(()=>window.__journeyIdentity);
 await page.locator('#map-rotation-controls [data-map-command="rotate_right"]').click();await page.locator('#view3d-toggle').click();await expect(page.locator('#map-bearing-compass')).toBeVisible();await page.keyboard.press('Escape');
 await page.locator('#recenter-map').click();await expect(page.locator('#recenter-map')).toHaveAttribute('data-centered','true');
 await page.locator('#view-toggle').click();await page.locator('#service-query').fill('Alpha');await expect(page.locator('#list-count')).toHaveText('2');await page.locator('#list-categories [data-need="cibo"]').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();await expect(page.locator('#sec-orari')).toContainText('11:00–12:00');
 for(const mode of ['2d','3d','2d','3d']){
  await page.locator('#detail-bar [data-service-options]').click();await page.locator('.service-options-dialog [data-map-menu]').click();await page.locator('#map-renderer-switch').click();await expect(page.locator('#map-renderer-switch')).toHaveAttribute('data-engine',mode);
  await expect(page.locator('#detail-top')).toContainText('Via Y');await expect(page.locator('#sec-orari')).toContainText('11:00–12:00');await expect(page.locator('#list-count')).toHaveText('2');await expect(page.locator('#service-query')).toHaveValue('Alpha');await expect(page.locator('#map .map-card-cluster')).toHaveAttribute('data-selected','true');await expect(page.locator('#map .user-dot')).toHaveCount(1);
 }
 await page.locator('#sheet-detail [data-close-service]').click();await expect(page.locator('#map-bearing-compass')).toBeVisible();expect(await page.evaluate(()=>window.__journeyIdentity)).toBe(identity);expect(await page.evaluate(()=>window.__fixRequests)).toBe(1);
expect(errors).toEqual([]);
});

for(const [width,language] of [[629,'it'],[320,'ar']])test('field references share source numbers and lazily resolve their own passage '+width+' '+language,async({page},info)=>{
 const errors=await fixture(page);await page.setViewportSize({width,height:662});if(width===320)await page.addInitScript(()=>window.localStorage.setItem('egi-text-zoom','200'));
 const source='https://example.invalid/original',ref=(key,field,occurrence=null)=>({id:key.repeat(64),field_key:'common/'+field,field,occurrence,source_id:source,source_name:'Fonte del servizio',source_url:source,date:'2026-12-18',kind:'assertion',relation:'supporting',availability:'available'});
 const refs=[{...ref('e','description'),availability:'fragment_unavailable'},ref('a','description'),ref('b','contacts',0),{...ref('c','description'),kind:'alternative'},{...ref('d','prestations',0),source_id:'https://example.invalid/other',source_name:'Altra fonte'}];let compact=0,fragments=0,deny=false;
 await page.route('**/api/community/catalogo/*/fonti?**',async route=>{
  const url=new URL(route.request().url()),reference=url.searchParams.get('reference');expect(url.searchParams.get('binding')).toBe(id(12));expect(url.searchParams.get('version')).toBe(id(51));
  if(reference){fragments++;if(deny)return route.fulfill({status:403,json:{error:'permission_denied'}});const selected=refs.find(ref=>ref.id===reference);return route.fulfill({json:{...snapshot,item_version_id:id(51),binding_id:id(12),reference:{...selected,quote:selected.field==='contacts'?'Telefono +390600002':selected.kind==='alternative'?'Una formulazione alternativa conservata':'Passaggio originale della descrizione',locator:'pagina 4'}}});}
  compact++;return route.fulfill({json:{...snapshot,item_version_id:id(51),binding_id:id(12),references:refs}});
 });
 await page.goto(path().replace('lang=it','lang='+language));await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();await expect(page.locator('#detail-top')).toContainText('Via Y');
 await expect(page.locator('#sec-info h4 .map-field-reference')).toHaveCount(0);const description=page.locator('[data-map-field-group="description"] .map-field-reference');await expect(description).toHaveText('[1]');await expect(page.locator('[data-map-field="contacts"] .map-field-reference')).toHaveText('[1]');await expect(page.locator('[data-map-field="prestations"] .map-field-reference')).toHaveText('[2]');expect(compact).toBe(1);expect(fragments).toBe(0);
 await description.focus();await page.keyboard.press('Enter');const dialog=page.locator('.map-evidence-dialog[open]');await expect(dialog).toContainText('Passaggio originale della descrizione');await expect(dialog).not.toContainText('pagina 4');await expect(dialog.locator('.evidence-field-name,.source-card-context')).toHaveCount(0);await expect(page.locator('#sec-fonti .source-badge')).toHaveText(['Fonte del servizio [1]','Altra fonte [2]']);await expect(page.locator('.r2-contact-row.has-field-reference')).toHaveCount(1);await expect(dialog.locator('a')).toHaveAttribute('href',source);const title=await dialog.locator('h2').boundingBox(),close=await dialog.locator('[data-evidence-close]').boundingBox();expect(Math.max(0,Math.min(title.x+title.width,close.x+close.width)-Math.max(title.x,close.x))).toBe(0);expect(fragments).toBe(1);
 await dialog.locator('[data-evidence-passage]').selectOption({value:'1'});await expect(dialog).toContainText('Una formulazione alternativa conservata');expect(fragments).toBe(2);await dialog.locator('[data-evidence-passage]').selectOption({value:'2'});await expect(dialog.locator('[role="alert"]')).toContainText(language==='ar'?'المقطع غير متاح':'passaggio non è disponibile');await expect(dialog.locator('option').last()).toContainText(language==='ar'?'بدون مقتطف':'senza estratto');
 const box=await dialog.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:info.outputPath('field-source-popup.png')});
 await page.keyboard.press('Escape');await expect(description).toBeFocused();await expect(page.locator('#detail-top')).toContainText('Via Y');
 deny=true;await page.locator('[data-map-field="contacts"] .map-field-reference').click();await expect(dialog.locator('[role="alert"]')).toBeVisible();await page.keyboard.press('Escape');await expect(page.locator('#detail-top')).toContainText('Via Y');await expect(page.locator('#list-count')).toHaveText('3');expect(errors).toEqual([]);
});

test('stale field evidence never clears or silently retargets the card',async({page})=>{
 const errors=await fixture(page);await page.route('**/api/community/catalogo/*/fonti?**',route=>route.fulfill({status:409,json:{error:'catalogue_changed'}}));
 await page.goto(path());await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();await expect(page.locator('#detail-top')).toContainText('Via Y');await expect(page.locator('#sec-fonti [role="status"]')).toContainText('versione è cambiata');await expect(page.locator('.map-field-reference')).toHaveCount(0);await expect(page.locator('#list-count')).toHaveText('3');await expect(page.locator('#sec-orari')).toContainText('11:00–12:00');expect(errors).toEqual([]);
});

test('late source metadata cannot decorate a different selected card',async({page})=>{
 const errors=await fixture(page);let release,started=0;const gate=new Promise(resolve=>{release=resolve;});
 await page.route('**/api/community/catalogo/*/fonti?**',async route=>{
  const url=new URL(route.request().url()),first=url.pathname.includes(id(1));if(first){started++;await gate;}
  const ref={id:(first?'a':'b').repeat(64),field_key:'common/description',field:'description',occurrence:null,source_id:'https://example.invalid/'+(first?'A':'B'),source_name:first?'Fonte A':'Fonte B',kind:'assertion',relation:'supporting',availability:'available'};
  try{await route.fulfill({json:{...snapshot,item_version_id:first?id(51):id(52),binding_id:first?id(12):id(13),...(url.searchParams.has('reference')?{reference:{...ref,quote:'Citazione soltanto della scheda B'}}:{references:[ref]})}});}catch{/* The page deliberately aborts the old card's read. */}
 });
 await page.goto(path());await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();await expect.poll(()=>started).toBe(1);
 await page.locator('#sheet-detail [data-close-service]').click();await page.locator('#service-query').fill('Service B');await page.locator('#poi-list .poi-item').click();await expect(page.locator('#detail-top h2')).toHaveText('Service B');await expect(page.locator('.map-field-reference')).toHaveCount(1);
 release();await page.locator('.map-field-reference').click();await expect(page.locator('.map-evidence-dialog')).toContainText('Fonte B');await expect(page.locator('.map-evidence-dialog')).toContainText('Citazione soltanto della scheda B');await page.keyboard.press('Escape');await expect(page.locator('#detail-top h2')).toHaveText('Service B');expect(errors).toEqual([]);
});

test('entry moderation retries one immutable decision and keeps sibling outcomes independent',async({page})=>{
 let calls=[];
 const target={preparation_id:prep,report_id:id(90),entry_path:'/api/community/preparazioni/'+prep+'/segnalazioni/'+id(90)+'/voci',entry_outcomes:{accepted:'Proposta accolta',rejected:'Proposta non accolta'}};
 await page.route('**/community/test-contextual-entry',route=>route.fulfill({contentType:'text/html',body:`<html><meta name="egi-local-token" content="fixture"><body data-preparation="${prep}">${[0,1].map(n=>`<article data-report-entry="${n}"><p data-entry-current>Da valutare</p><form data-report-entry-form data-entry-index="${n}" data-entry-sequence="0"><select name="outcome"><option value="accepted">Accolta</option><option value="rejected">Respinta</option></select><textarea name="reason" required></textarea><button type="submit" disabled>Registra</button><button type="button" data-entry-reconnect hidden>Ricollega</button><p data-entry-status></p></form></article>`).join('')}<script type="module">import {bindReportEntries} from '/static/js/features/community/report-entries.js';bindReportEntries(document,${JSON.stringify(target)});</script></body></html>`}));
 await page.route('**/voci/*/eventi',async route=>{const body=route.request().postDataJSON();calls.push(body);const entry=Number(route.request().url().split('/').at(-2));if(calls.length===1)return route.fulfill({status:503,json:{error:'uncertain'}});return route.fulfill({json:{preparation_id:prep,report_id:id(90),entry_index:entry,event_seq:1,outcome:body.outcome,receipt:id(95)}});});
 await page.goto('/community/test-contextual-entry');const first=page.locator('[data-report-entry="0"]'),second=page.locator('[data-report-entry="1"]');
 await first.locator('textarea').fill('Prima decisione');await first.locator('[type="submit"]').click();await expect(first.locator('[data-entry-status]')).toContainText('non confermato');await expect(first.locator('textarea')).toBeDisabled();
 await first.locator('[type="submit"]').click();await expect(first.locator('[data-entry-current]')).toHaveText('Proposta accolta');expect(calls[0]).toEqual(calls[1]);await expect(second.locator('[data-entry-current]')).toHaveText('Da valutare');
 await second.locator('select').selectOption('rejected');await second.locator('textarea').fill('Seconda decisione');await second.locator('[type="submit"]').click();await expect(second.locator('[data-entry-current]')).toHaveText('Proposta non accolta');expect(calls).toHaveLength(3);
});

async function reportFixture(page,{stale=false}={}){
 const errors=await fixture(page);const sent=[];
 const fields={'common/description':{label:'Descrizione',scope:'common',present:true,value:'Parent description'},'card/provider':{label:'Ente',scope:'card',present:false,value:null},['site/'+id(12)+'/schedules']:{label:'Orari della sede',scope:'site',present:true,value:[]}};
 await page.route('**/segnalazioni/campi-mappa?**',route=>{const url=new URL(route.request().url());expect(url.searchParams.get('item')).toBe(id(1));expect(url.searchParams.get('version')).toBe(id(51));expect(url.searchParams.get('binding')).toBe(id(12));return route.fulfill({json:{preparation_id:prep,item_id:id(1),item_version_id:id(51),binding_id:id(12),can_submit:true,fields,kinds:{card_error:'Errore nella scheda',technical:'Problema tecnico della mappa'}}});});
 await page.route('**/segnalazioni/contestuali',route=>{const body=route.request().postDataJSON();sent.push(body);if(stale)return route.fulfill({status:409,json:{error:'report_viewed_version_changed'}});if(sent.length===1)return route.fulfill({status:503,json:{error:'uncertain'}});return route.fulfill({json:{report_id:id(90),receipt:id(90),preparation_id:prep,item_id:id(1),viewed_version_id:id(51),binding_id:id(12),entry_count:body.payload.entries.length}});});
 return {errors,sent};
}

test('Map report popup preserves multiple fields, cancellation and immutable uncertain retry',async({page},info)=>{
 const {errors,sent}=await reportFixture(page);await page.setViewportSize({width:629,height:662});await page.goto(path());await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();await page.locator('#detail-content [data-map-report]').click();
 const dialog=page.locator('.map-report-dialog[open]');await expect(dialog).toContainText('Via Y');await expect(dialog.locator('[data-map-report-form]')).toBeVisible();expect(sent).toHaveLength(0);
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);expect(sent).toHaveLength(0);await page.locator('#detail-content [data-map-report]').click();
 await dialog.locator('[data-report-select][value="common/description"]').check();await dialog.locator('[data-report-field="common/description"] [data-entry-explanation]').fill('La descrizione va verificata');await dialog.locator('[data-report-select][value="card/provider"]').check();await dialog.locator('[data-report-field="card/provider"] [data-entry-correction]').fill('Ente proposto');
 page.once('dialog',prompt=>prompt.dismiss());await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
 await dialog.locator('[type="submit"]').click();await expect(dialog.locator('[data-report-send]')).toBeVisible();expect(sent).toHaveLength(0);await page.screenshot({path:info.outputPath('report-review.png')});
 await dialog.locator('[data-report-send]').click();await expect(dialog.locator('[data-report-status]')).toContainText('non confermato');await expect(dialog.locator('[data-report-edit]')).toBeHidden();await dialog.locator('[data-report-send]').click();await expect(dialog.locator('[data-report-status]')).toContainText('ricevuta nella coda');expect(sent).toHaveLength(2);expect(sent[0]).toEqual(sent[1]);expect(sent[0].payload.entries.map(x=>x.field_key)).toEqual(['common/description','card/provider']);expect(sent[0].payload.entries[0].displayed_value).toBe('Parent description');await page.keyboard.press('Escape');await expect(page.locator('#detail-top')).toContainText('Via Y');await expect(page.locator('#list-count')).toHaveText('3');expect(errors).toEqual([]);
});

test('stale report submission retains its proposal without choosing another target',async({page})=>{
 const {errors,sent}=await reportFixture(page,{stale:true});await page.goto(path());await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();await page.locator('#detail-content [data-map-report]').click();const dialog=page.locator('.map-report-dialog[open]');await dialog.locator('[data-report-select][value="card/provider"]').check();await dialog.locator('[data-entry-correction]').filter({visible:true}).fill('Ente corretto');await dialog.locator('[type="submit"]').click();await dialog.locator('[data-report-send]').click();await expect(dialog.locator('[data-report-status]')).toContainText('contesto');await expect(dialog).toContainText('Ente corretto');await expect(dialog.locator('[data-report-send]')).toBeDisabled();expect(sent).toHaveLength(1);expect(errors).toEqual([]);
});

test('report from options uses its own binding presentation instead of retained detail DOM',async({page})=>{
 const {sent}=await reportFixture(page);await page.goto(path());await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();
 await expect(page.locator('[data-map-field-group="description"]')).toBeVisible();await page.evaluate(()=>{const node=document.querySelector('[data-map-field-group="description"]');node.textContent='STALE DIFFERENT CARD DESCRIPTION';});
 await page.locator('#detail-bar [data-service-options]').click();await page.locator('.service-options-dialog [data-map-report]').click();const modal=page.locator('.map-report-dialog[open]');await modal.locator('[data-report-select][value="common/description"]').check();await expect(modal.locator('.report-shown-value').filter({visible:true})).toHaveText('Parent description');await modal.locator('[data-entry-explanation]').filter({visible:true}).fill('Own selected binding');await modal.locator('[type="submit"]').click();await modal.locator('[data-report-send]').click();await expect(modal.locator('[data-report-status]')).toContainText('non confermato');expect(sent[0].payload.entries[0].displayed_value).toBe('Parent description');
});

test('disposing a dirty report aborts reads and removes its unload guard',async({page})=>{
 await fixture(page);await page.goto(path());
 const value=await page.evaluate(async()=>{
  const {createContextualReport}=await import('/static/js/features/services/contextual-report.js'),{Lifecycle}=await import('/static/js/lifecycle.js');
  const scope=new Lifecycle(),guards=new Set(),add=window.addEventListener.bind(window),remove=window.removeEventListener.bind(window);let signal;
  window.addEventListener=(type,fn,...args)=>{if(type==='beforeunload')guards.add(fn);return add(type,fn,...args);};window.removeEventListener=(type,fn,...args)=>{if(type==='beforeunload')guards.delete(fn);return remove(type,fn,...args);};
  const controller=createContextualReport({loader:{reportTargets:async(raw,read)=>{signal=read;return {preparation_id:'prep',item_id:'item',item_version_id:'version',binding_id:null,can_submit:true,fields:{item:{label:'Scheda',present:true}},kinds:{technical:'Problema tecnico'}};}},context:{localCatalogue:{mode:'trial',preparation_id:'prep'}},scope,translate:(key,values,fallback)=>fallback});
  const button=document.createElement('button');document.body.append(button);controller.open({raw:{id:'item',item_version_id:'version'}},button,null);await Promise.resolve();await Promise.resolve();const node=document.querySelector('.map-report-dialog input');node.checked=true;node.dispatchEvent(new Event('input',{bubbles:true}));const before=guards.size;scope.dispose();const result={before,after:guards.size,aborted:signal.aborted,dialogs:document.querySelectorAll('.map-report-dialog').length};window.addEventListener=add;window.removeEventListener=remove;button.remove();return result;
 });expect(value).toEqual({before:1,after:0,aborted:true,dialogs:0});
});

test('report popup stays readable at 320 pixels with Arabic and enlarged text',async({page},info)=>{
 await reportFixture(page);await page.setViewportSize({width:320,height:662});await page.addInitScript(()=>window.localStorage.setItem('egi-text-zoom','200'));await page.goto(path().replace('lang=it','lang=ar'));await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();await page.locator('#detail-content [data-map-report]').click();const modal=page.locator('.map-report-dialog[open]');await expect(modal.locator('[data-map-report-form]')).toBeVisible();const box=await modal.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(320);expect(await modal.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await modal.locator('[data-report-select][value="card/provider"]').check();await modal.locator('[data-entry-correction]').filter({visible:true}).fill('جهة مقترحة');await modal.locator('[type="submit"]').click();await expect(modal.locator('[data-report-send]')).toBeVisible();await page.screenshot({path:info.outputPath('report-ar-320-200.png')});
});


test('disabled management action has opaque styling and separate spacing',async({page})=>{
 const errors=await fixture(page);await page.setViewportSize({width:319,height:649});await page.goto(path('3d','&servizio='+id(1)+'&binding='+id(11)));
 const claim=page.locator('.service-end-actions .claim-service'),report=page.locator('.service-end-actions .report-error');await expect(claim).toBeDisabled();
 const treatment=await claim.evaluate(node=>{const style=window.getComputedStyle(node);return {background:style.backgroundColor,opacity:style.opacity};});expect(treatment).toEqual({background:'rgb(236, 235, 230)',opacity:'1'});
 const a=await claim.boundingBox(),b=await report.boundingBox();expect(b.y-a.y-a.height).toBeGreaterThanOrEqual(11);expect(errors).toEqual([]);
});

test('wrapped labels have equal text-to-icon gaps on either side',async({page})=>{
 await fixture(page);await page.setViewportSize({width:816,height:741});await page.goto(path());await expect(page.locator('#list-count')).toHaveText('3');
 const result=await page.evaluate(async()=>{
  const {createPlaceMarker,layoutPlaceNames}=await import('/static/js/features/map/place-markers.js');const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2000;pointer-events:none';document.body.append(host);
  const entries=[{x:760,y:150},{x:50,y:350}].map((point,index)=>{const view=createPlaceMarker({onExpand(){},onChoose(){}});view.el.style.position='absolute';view.el.style.left=point.x-22+'px';view.el.style.top=point.y-22+'px';host.append(view.el);view.update({name:'Umana – Via Quattro Novembre',compactName:'Umana – Via Quattro Novembre',html:'<span class="place-dot"></span>',label:'Label',serviceCount:1,categories:[],choose(){}});return {key:String(index),view,point,expanded:false};});
  layoutPlaceNames(entries,{width:816,height:741,zoom:18});return entries.map(({view,point})=>{const range=document.createRange();range.selectNodeContents(view.name);const rects=[...range.getClientRects()],left=Math.min(...rects.map(r=>r.left)),right=Math.max(...rects.map(r=>r.right));return {hidden:view.name.hidden,gap:point.x>400?point.x-15-right:left-point.x-15,align:window.getComputedStyle(view.name).textAlign};});
 });for(const row of result){expect(row.hidden).toBe(false);expect(row.align).toBe('left');expect(Math.abs(row.gap-8)).toBeLessThan(2);}
});

for(const markerCount of [8,14])test('early fan circle or spiral animates and preserves all sites '+markerCount,async({page},info)=>{
 const errors=await fixture(page,{markerCount});await page.setViewportSize({width:816,height:741});
 await page.addInitScript(()=>{void import('/static/vendor/maplibre-gl-6.19.0/maplibre-gl.mjs').then(engine=>{const on=engine.Map.prototype.on;engine.Map.prototype.on=function(...args){window.__actualGL=this;return on.apply(this,args);};});});
 await page.goto(path('3d'));await expect(page.locator('#list-count')).toHaveText(String(markerCount));await page.evaluate(()=>window.__actualGL.jumpTo({center:[12.49,41.9],zoom:16,pitch:0}));await page.locator('#map .map-card-cluster').click();
 const targets=page.locator('#map .map-spider-member');await expect(targets).toHaveCount(markerCount);expect(await page.evaluate(()=>window.__actualGL.getZoom())).toBe(16);await expect(targets.first()).toHaveCSS('animation-name','map-spider-open');
 await expect.poll(()=>targets.first().evaluate(node=>['0px','0px 0px'].includes(window.getComputedStyle(node).translate))).toBe(true);
 const points=await targets.evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};}));for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)expect(Math.abs(points[i].x-points[j].x)>=44||Math.abs(points[i].y-points[j].y)>=44).toBe(true);
 if(markerCount===8){const cx=points.reduce((s,p)=>s+p.x,0)/8,cy=points.reduce((s,p)=>s+p.y,0)/8,r=points.map(p=>Math.hypot(p.x-cx,p.y-cy));expect(Math.max(...r)-Math.min(...r)).toBeLessThan(1);}
 await page.screenshot({path:info.outputPath('animated-fan.png')});await page.keyboard.press('Escape');await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#map .map-card-cluster').click();await expect(targets).toHaveCount(markerCount);await expect(targets.first()).toHaveCSS('animation-name','none');expect(errors).toEqual([]);
});

for(const width of [373,1046])test('clean schedules warnings and pointer focus '+width,async({page},info)=>{
 const errors=await fixture(page,{richHours:true});await page.setViewportSize({width,height:741});
 await page.goto(path('3d'));await expect(page.locator('#list-count')).toHaveText('3');await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();
 const close=page.locator('#sheet-detail .service-close');
 expect(await close.evaluate(node=>window.getComputedStyle(node).outlineStyle)).toBe('none');
 await close.focus();await page.keyboard.press('Tab');expect(await page.locator(':focus').evaluate(node=>window.getComputedStyle(node).outlineStyle)).not.toBe('none');
 const hours=page.locator('#sec-orari');await expect(hours).toContainText('Lun–Sab');await expect(hours.locator('.r2-hours-note')).toHaveText('Colazione');await expect(hours).not.toContainText('Colazione da Lunedì');
 await hours.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('normalized-hours.png')});
 const cost=page.locator('[data-map-field="costs"]');await cost.scrollIntoViewIfNeeded();await expect(cost).toHaveText(/Gratuito/);const indicator=cost.locator('summary');await indicator.click();const popup=cost.locator('.trial-scope-popup');await expect(popup).toBeVisible();await expect(popup).toHaveText('Publisher gratuito:true; applicability/conditions unresolved');
 const bounds=await popup.boundingBox(),icon=await indicator.boundingBox();expect(bounds.y).toBeGreaterThanOrEqual(icon.y+icon.height);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
 expect(await indicator.locator('span').evaluate(node=>window.getComputedStyle(node).backgroundColor)).toBe('rgb(255, 228, 139)');
 await page.screenshot({path:info.outputPath('scope-explanation.png')});expect(errors).toEqual([]);
});

test('literal weekday restatements coalesce with one source control and all passages',async({page})=>{
 const errors=await fixture(page,{richHours:'literal'});
 const refs=Array.from({length:10},(_,i)=>({id:i.toString(16).padStart(64,'0'),field:'schedules',field_key:'site/schedules',occurrence:i,source_id:'https://example.invalid/timetable',source_name:'Fonte orari',availability:'available'}));
 await page.route('**/api/community/catalogo/*/fonti?**',route=>{const key=new URL(route.request().url()).searchParams.get('reference'),ref=refs.find(value=>value.id===key);return route.fulfill({json:{...snapshot,item_version_id:id(51),binding_id:id(12),...(key?{reference:{...ref,quote:'Passaggio '+ref.occurrence}}:{references:refs})}});});
 await page.goto(path());await expect(page.locator('#list-count')).toHaveText('3');await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();
 const hours=page.locator('#sec-orari');await expect(hours.locator('.r2-hours-row')).toHaveCount(1);await expect(hours.locator('.r2-hours-note')).toHaveCount(0);await expect(hours).toContainText('Lun–Ven 09:00–12:00, 13:00–16:00');
 const reference=hours.locator('.map-field-reference');await expect(reference).toHaveCount(1);await reference.click();const dialog=page.locator('.map-evidence-dialog[open]');await expect(dialog.locator('option')).toHaveCount(10);await dialog.locator('select').selectOption({value:'9'});await expect(dialog).toContainText('Passaggio 9');expect(errors).toEqual([]);
});

for(const [width,language] of [[629,'it'],[320,'ar']])test('structured source passages are readable and highlighted '+width+' '+language,async({page},info)=>{
 const errors=await fixture(page);await page.setViewportSize({width,height:662});if(width===320)await page.addInitScript(()=>window.localStorage.setItem('egi-text-zoom','200'));
 const source='https://example.invalid/original',ref={id:'a'.repeat(64),field_key:'common/description',field:'description',occurrence:null,source_id:source,source_name:'Fonte originale',source_url:source,kind:'assertion',availability:'available'};
 const name=language==='ar'?'مهاجرون':'Migranti',description=language==='ar'?'الدخول مخصص للمهاجرين':'Accesso riservato a persone migranti';
 await page.route('**/api/community/catalogo/*/fonti?**',route=>route.fulfill({json:{...snapshot,item_version_id:id(51),binding_id:id(12),...(new URL(route.request().url()).searchParams.has('reference')?{reference:{...ref,quote:JSON.stringify({id:'INTERNAL-ID',nome:{it:'Migranti',ar:'مهاجرون'},descrizione:{it:'Accesso riservato a persone migranti',ar:'الدخول مخصص للمهاجرين'}})}}:{references:[ref]})}}));
 await page.goto(path().replace('lang=it','lang='+language));await expect(page.locator('#list-count')).toHaveText('3');await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').filter({hasText:'Via Y'}).click();await page.locator('[data-map-field-group="description"] .map-field-reference').click();
 const passage=page.locator('.map-evidence-dialog .source-excerpt');await expect(passage.locator('mark')).toHaveText([name,description]);await expect(passage).not.toContainText('INTERNAL-ID');await expect(passage).not.toContainText('{');await expect(page.locator('.map-evidence-dialog a')).toHaveAttribute('href',source);
 const bounds=await page.locator('.map-evidence-dialog').boundingBox();expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);await page.screenshot({path:info.outputPath('readable-source-quote.png')});expect(errors).toEqual([]);
});
