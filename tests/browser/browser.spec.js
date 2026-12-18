/** Visible app journeys, controlled navigation faults and unchanged synthetic snapshots. */
import {test,expect} from '@playwright/test';
import {openMap,openSaved,saveTo,seedCollection,SERVICE,localLayersFixture} from './helpers.js';

/** Use real HTTP/DOM boundaries with explicit catalogue identities and request revisions. */
async function catalogueFixture(page){
 const snapshot='12345678-1234-1234-1234-123456789012',calls=[];
 const street={schema_version:1,kind:'street',street_id:'1',snapshot_id:snapshot,label:'VIA OSTIENSE, Roma',display_label:'Via Ostiense, Roma',
  address:{street:'VIA OSTIENSE',civic:null,city:'Roma'},display_address:{street:'Via Ostiense',civic:null,city:'Roma'}};
 await page.route('**/api/address-catalog/v1/suggest',async route=>{
  const body=route.request().postDataJSON();
  await route.fulfill({json:{schema_version:1,snapshot_id:snapshot,input_revision:body.input_revision,suggestions:[street]}});
 });
 await page.route('**/api/address-catalog/v1/map-point',async route=>{
  const body=route.request().postDataJSON();calls.push(body);
  await route.fulfill({json:{...street,display_label:'Via Ostiense'+(body.civic?' '+body.civic:'')+', Roma',
   point_kind:body.civic?'source_civic':'street_representative',map_point:{latitude:41.9,longitude:12.5,crs:'EPSG:4326',source_crs:'EPSG:6706'}}});
 });
 return calls;
}

test('ANNCSU literal completion waits for submission and preserves qualified civic identity',async({page})=>{
 const calls=await catalogueFixture(page);await openMap(page);
 await page.locator('[data-sheet="location"]').click();
 const input=page.locator('#addr-input');await input.fill('Osti');
 await expect(input).toHaveAttribute('aria-expanded','true');await input.press('Tab');
 await expect(input).toHaveValue('Ostiense');expect(calls).toHaveLength(0);
 await input.fill('Ostiense 12/A');await input.press('Enter');
 await expect(page.locator('#sheet-location')).not.toHaveClass(/shown/);
 expect(calls.at(-1)).toMatchObject({street_id:'1',civic:'12/A',allow_approximate_coordinates:false});
 await page.locator('[data-sheet="location"]').click();
 await expect(page.locator('#loc-status')).toContainText('Via Ostiense 12/A');
 await expect(page.locator('#loc-status')).toContainText('Coordinate ANNCSU');
});

test('ANNCSU street point is explicit and suggestions remain attached on narrow Arabic sheets',async({page})=>{
 await page.setViewportSize({width:390,height:844});const calls=await catalogueFixture(page);await openMap(page,'ar');
 await page.locator('[data-sheet="location"]').click();
 const input=page.locator('#addr-input');await input.fill('Osti');
 await expect(input).toHaveAttribute('aria-expanded','true');
 const field=await input.boundingBox(),menu=await page.locator('#address-results').boundingBox();
 expect(Math.abs(field.width-menu.width)).toBeLessThan(1);expect(Math.abs(field.x-menu.x)).toBeLessThan(1);
 await expect(input).toHaveAttribute('dir','ltr');
 await page.locator('#address-results [role="option"]').click();expect(calls).toHaveLength(0);
 await input.press('Enter');await expect(page.locator('#sheet-location')).not.toHaveClass(/shown/);
 expect(calls.at(-1)).toMatchObject({civic:null,allow_approximate_coordinates:true});
});

test('ANNCSU stale catalogue requires renewed selection without external fallback',async({page})=>{
 await catalogueFixture(page);await openMap(page);let fallback=0;
 await page.route('**/api/preview/address-search',route=>{fallback++;return route.abort();});
 await page.route('**/api/address-catalog/v1/map-point',route=>route.fulfill({status:409,json:{code:'snapshot_changed'}}));
 await page.locator('[data-sheet="location"]').click();const input=page.locator('#addr-input');await input.fill('Via Ostiense');await input.press('Enter');
 await expect(page.locator('#address-search-status')).toContainText('Seleziona nuovamente');
 await expect(page.locator('#sheet-location')).toHaveClass(/shown/);expect(fallback).toBe(0);
});

for(const [language,caption] of [['en','Find an address in Rome'],['fr','Chercher une adresse à Rome'],['ca','Cerca una adreça a Roma']]){
 test('ANNCSU translated search and keyboard street refinement '+language,async({page})=>{
  const calls=await catalogueFixture(page);await openMap(page,language);
  await page.locator('[data-sheet="location"]').click();
  await expect(page.locator('label[for="addr-input"]')).toHaveText(caption);
  const input=page.locator('#addr-input');await input.fill('Osti');
  await expect(input).toHaveAttribute('aria-expanded','true');await input.press('ArrowDown');await input.press('Enter');
  await expect(input).toHaveValue('Via Ostiense ');expect(calls).toHaveLength(0);
  await input.press('Enter');await expect(page.locator('#sheet-location')).not.toHaveClass(/shown/);
  expect(calls.at(-1)).toMatchObject({civic:null,allow_approximate_coordinates:true});
 });
}

test('empty library stays in the shell with a visible operable exit',async({page})=>{
  await openMap(page);const original=page.url();
  await openSaved(page);expect(page.url()).toBe(original);
  await expect(page.locator('#saved-groups')).toContainText('Non hai ancora salvato preferiti');
  const exit=page.locator('#sheet-saved [data-close]');await expect(exit).toBeVisible();
  await exit.click();await expect(page.locator('#sheet-saved')).not.toHaveClass(/shown/);
  await expect(page.locator('[data-sheet="settings"]')).toBeFocused();
});

test('list/detail bookmarks, independent memberships and map/catalog round trip',async({page})=>{
  const unsaved='00000000-0000-0000-0000-000000000009';
  await page.route(/\/api\/public\/services\?/,async route=>{
    const response=await route.fetch(),services=await response.json();
    const extra=structuredClone(services[0]);
    Object.assign(extra,{id:unsaved,name:'Zeta servizio non salvato',service_title:'Zeta servizio non salvato',place_id:'unsaved-place'});
    extra.place={...extra.place,id:'unsaved-place',geometry:{type:'Point',coordinates:[12.51,41.91]}};
    await route.fulfill({response,json:[...services,extra]});
  });
  await openMap(page);
  await expect(page.locator('#poi-list [data-favorite-id]')).toHaveCount(0);
  await page.locator('#poi-list .poi-item').first().click();
  const detailBookmark=page.locator('#sheet-detail [data-favorite-id]');
  await page.locator('#sheet-detail [data-add-to-list]').click();await saveTo(page);
  await expect(detailBookmark).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#sheet-detail')).toHaveClass(/shown/);
  await page.locator('#sheet-detail [data-add-to-list]').click();await saveTo(page,'new','Operatori');
  await page.locator('#sheet-detail .service-close').click();
  await openSaved(page);
  await expect(page.locator('#saved-groups .service-list-item')).toHaveCount(2);
  await expect(page.locator('#saved-groups')).toContainText('Via Esempio');
  await expect(page.locator('#saved-groups .list-who')).toHaveCount(0);
  await page.locator('[data-saved-group="favorites"] [data-add-to-list]').click();
  await page.locator('dialog[open] [data-remove]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#saved-groups .service-list-item')).toHaveCount(1);
  await page.locator('[data-saved-map]:not([disabled])').click();
  await expect(page.locator('#saved-map-name')).toHaveText('Operatori');
  await expect(page.locator('#saved-map-back')).toBeVisible();await page.locator('#saved-map-back').click();
  await expect(page.locator('#sheet-saved')).toHaveClass(/shown/);
  await page.locator('[data-saved-map]:not([disabled])').click();
  await page.locator('#view-toggle').click();
  const secondary=page.locator('#poi-list .service-list-item[data-id="'+unsaved+'"]');
  await expect(page.locator('#poi-list .service-list-item')).toHaveCount(1);
  await expect(secondary).toHaveCount(0);
  await page.locator('#favorites-show-all').click();
  await expect(page.locator('#saved-map-nav')).not.toBeVisible();
  await expect(page.locator('#poi-list .service-list-item')).toHaveCount(2);
  await expect(secondary).toBeVisible();
  // An equivalent retained-filter result must fail this exact restoration assertion.
  await secondary.evaluate(button=>{button.style.display='none';});
  let rejected=false;try{await expect(secondary).toBeVisible({timeout:250});}catch{rejected=true;}
  expect(rejected).toBe(true);
  await secondary.evaluate(button=>{button.style.removeProperty('display');});
  await expect(secondary).toBeVisible();
});

test('storage denial keeps navigation usable without a false saved state',async({page})=>{
  await page.addInitScript(()=>{Object.defineProperty(indexedDB,'open',{value:()=>{throw new DOMException('Denied','SecurityError');}});});
  await openMap(page);await page.locator('#poi-list .poi-item').first().click();await expect(page.locator('#sheet-detail [data-favorite-id]')).toBeDisabled();await page.locator('#sheet-detail [data-close-service]').click();
  await openSaved(page);await expect(page.locator('#saved-status')).not.toBeEmpty();
  await page.locator('#sheet-saved [data-close]').click();
  await expect(page.locator('#view-toggle')).toBeVisible();
});

test('network failure reports failed save and leaves the dialog dismissible',async({page})=>{
  await openMap(page);
  await page.locator('#poi-list .poi-item').first().click();
  await page.route('**/api/public/services/'+SERVICE+'?**',route=>route.abort());
  await page.locator('#sheet-detail [data-add-to-list]').click();
  const dialog=page.locator('dialog[open]');await dialog.locator('[type="submit"]').click();
  await expect(dialog.locator('[role="status"]')).not.toBeEmpty();
  await expect(page.locator('#sheet-detail [data-favorite-id]')).toHaveAttribute('aria-pressed','false');
  await dialog.locator('[data-cancel]').click();await expect(dialog).not.toBeVisible();
});

test('visible-return assertion rejects an equivalent missing-control fault',async({page})=>{
  await openMap(page);await openSaved(page);
  const exit=page.locator('#sheet-saved [data-close]');
  await exit.evaluate(node=>node.style.display='none');
  let rejected=false;try{await expect(exit).toBeVisible({timeout:250});}catch{rejected=true;}
  expect(rejected).toBe(true);
  await exit.evaluate(node=>node.style.removeProperty('display'));
  await exit.click();await expect(page.locator('#sheet-saved')).not.toHaveClass(/shown/);
});

test('authenticated Community views retain organizations, roles and selective submitted content',async({page,context,baseURL},info)=>{
  await context.addCookies([{name:'egi_fixture',value:'moderator',url:baseURL}]);
  const fixture=await (await page.request.get('/__fixtures/preparation')).json();
  let current=structuredClone(fixture.payload),version=fixture.version,submitted;
  const workspace=()=>({id:fixture.id,title:'Preparazione sintetica',source_id:fixture.source,state:'active',permission:'owner',
    owner_actor_id:'synthetic-author',current_input_id:fixture.input,input_metadata:{public_attestation:false},metadata_revision:1,
    items:[{item_id:fixture.item,outcome:current.outcome,display_name:current.service.name},
      {item_id:'private-sibling',outcome:'review',display_name:'NON_INVIATO_PRIVATO'}],grants:[]});
  await page.route('**/moderazione/contribuisci/api/**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname,body=request.postDataJSON();
    let value;
    if(path.endsWith('/persone'))value={items:[]};
    else if(path.endsWith('/preparazioni'))value={items:[{id:fixture.id,title:'Preparazione sintetica'}]};
    else if(path.endsWith('/input/'+fixture.input))return route.fulfill({contentType:'text/plain',body:fixture.original});
    else if(path.endsWith('/cronologia'))value={versions:[],after:0,has_more:false};
    else if(path.endsWith('/schede/'+fixture.item))value={version:{id:version,payload:current}};
    else if(path.endsWith('/schede') && request.method()==='POST'){
      current=structuredClone(body.changes[0].payload);version=String(Number(version.slice(-2)) + 1);
      value={operation_id:'fixture-operation',items:[{item_id:fixture.item,after:version}]};
    }else if(path.endsWith('/invii')){
      expect(body.items).toEqual([{item_id:fixture.item,expected_version:version}]);
      submitted=structuredClone(current);value={items:[{item_id:fixture.item,outcome:'submitted',receipt:{contribution_id:'fixture'}}]};
    }else if(path.endsWith('/catalogo'))value={entries:[],has_more:false};
    else if(path.endsWith('/preparazioni/'+fixture.id))value=workspace();
    else return route.fulfill({status:404,json:{code:'unexpected-fixture-request'}});
    await route.fulfill({json:value});
  });
  await page.goto('/moderazione/contribuisci?id='+fixture.id);
  await page.locator('#card-list [data-item="'+fixture.item+'"]').click();
  await expect(page.locator('#editable-fields')).toContainText('Associazione Alfa');
  await expect(page.locator('#editable-fields')).toContainText('Comune Beta');
  await expect(page.locator('#editable-fields')).toContainText('aiuto documenti');
  await expect(page.locator('#editable-fields')).toContainText('Supporto sociale');
  await expect(page.locator('#editable-fields')).toContainText('finanziatore');
  const name=page.locator('[data-path="/service/name"]');await name.fill('Sportello corretto');
  await page.locator('#view-fields').click();await expect(name).toHaveValue('Sportello corretto');
  await expect(page.locator('#editable-fields')).toContainText('Comune Beta');
  await page.locator('#view-card').click();await expect(name).toHaveValue('Sportello corretto');
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    await page.setViewportSize(viewport);await page.screenshot({path:info.outputPath('preparation-'+viewport.width+'.png'),fullPage:true});
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('#card-outcome').selectOption('confirmed');
  await page.locator('#submit-card').click();await expect(page.locator('#submission-link')).toBeVisible();
  expect(submitted.resolutions).toEqual(fixture.payload.resolutions);
  expect(submitted.source_facts).toEqual(fixture.payload.source_facts);
  await page.route('**/moderazione/contributo/fixture',async route=>{
    const response=await route.fetch();let html=await response.text();
    html=html.replace(/(<script id="community-review-context" type="application\/json">)(.*?)(<\/script>)/s,(_all,start,data,end)=>{
      const context=JSON.parse(data);context.snapshot.values=submitted;context.snapshot.evidence=submitted.evidence;
      return start+JSON.stringify(context).replaceAll('<','\\u003c')+end;
    });
    await route.fulfill({response,body:html});
  });
  await page.locator('#submission-link').click();
  await expect(page.locator('#review-editor [data-path="/service/name"]')).toHaveValue('Sportello corretto');
  await expect(page.locator('#review-editor')).toContainText('Associazione Alfa');
  await expect(page.locator('#review-editor')).toContainText('Comune Beta');
  await expect(page.locator('#review-editor')).toContainText('Supporto sociale');
  await expect(page.locator('#review-editor')).toContainText('finanziatore');
  await expect(page.locator('body')).not.toContainText('NON_INVIATO_PRIVATO');
  await page.locator('#review-fields').click();
  await expect(page.locator('#review-editor')).toContainText('aiuto documenti');
  const copied=await page.locator('#community-review-context').textContent();
  expect(JSON.parse(copied).snapshot.evidence).toEqual(submitted.evidence);
  await page.screenshot({path:info.outputPath('moderation-1440.png'),fullPage:true});
});

test('one place activation raises its pin and opens a nonmodal half preview',async({page})=>{
 await page.setViewportSize({width:725,height:741});await page.route('https://**/*',route=>route.abort());await page.goto('/map?lang=it&vista=2d');
 const dot=page.locator('.place-target').first(),sheet=page.locator('#sheet-detail');await expect(dot).toBeVisible();
 const bounds=await dot.boundingBox();expect(bounds.width).toBeGreaterThanOrEqual(44);expect(bounds.height).toBeGreaterThanOrEqual(44);
 await dot.focus();await expect(sheet).not.toHaveClass(/shown/);await page.keyboard.press('Enter');
 await expect(dot).toHaveAttribute('aria-expanded','true');await expect(sheet).toHaveClass(/shown/);await expect(page.locator('.place-card')).toHaveCount(0);
 const half=await sheet.boundingBox();expect(half.height).toBeGreaterThan(330);expect(half.height).toBeLessThan(400);
 await expect(page.locator('#backdrop')).not.toHaveClass(/shown/);await expect(page.locator('#map')).toBeVisible();
 await page.locator('#detail-toggle').click();await expect(sheet).toHaveClass(/detail-expanded/);await expect.poll(async()=>(await sheet.boundingBox()).height).toBeGreaterThan(half.height+100);
 await page.locator('#sheet-detail .service-close').click();await expect(dot).toHaveAttribute('aria-expanded','false');
 await dot.focus();await page.keyboard.press('Enter');await expect(sheet).toHaveClass(/shown/);await page.keyboard.press('Escape');await expect(sheet).not.toHaveClass(/shown/);
});

test('selected pin and half preview retain Arabic and RTL',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?lang=ar&vista=2d');
 const dot=page.locator('.place-target').first();await expect(dot).toBeVisible();await dot.click();
 await expect(page.locator('#sheet-detail')).toHaveClass(/shown/);await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(dot).toHaveAttribute('aria-label',/خدمات/);await expect(page.locator('.place-ground:visible')).toHaveCount(1);
 expect(await page.locator('.place-name:visible').first().evaluate(el=>window.getComputedStyle(el).direction)).toBe('rtl');
});

test('raised head and stem end on the original source anchor',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?lang=it&vista=2d');
 const dot=page.locator('.place-target').first();await expect(dot).toBeVisible();await dot.click();
 const root=dot.locator('..'),ground=root.locator('.place-ground'),stem=root.locator('.place-stem');await expect(ground).toBeVisible();
 const {anchor,foot,head,shaft}=await root.evaluate(el=>{
  const box=node=>{const b=node.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};
  return {anchor:box(el),foot:box(el.querySelector('.place-ground')),head:box(el.querySelector('.place-dot')),shaft:box(el.querySelector('.place-stem'))};
 });
 expect(Math.abs(anchor.x+22-foot.x-foot.width/2)).toBeLessThan(1);expect(Math.abs(anchor.y+22-foot.y-foot.height/2)).toBeLessThan(1);
 expect(head.height).toBe(66);expect(head.y+head.height).toBeLessThan(foot.y);expect(Math.abs(shaft.x+shaft.width/2-foot.x-foot.width/2)).toBeLessThan(1);
 expect(Math.abs(shaft.y+shaft.height-foot.y-foot.height/2)).toBeLessThan(1);
});

for(const dir of ['ltr','rtl'])test(`vehicle details stay inside a narrow viewport in ${dir}`,async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d');
 await page.evaluate(async dir=>{
  const {createBuses}=await import('/static/js/features/buses/index.js');document.documentElement.dir=dir;
  const box=document.createElement('div');Object.assign(box.style,{position:'fixed',inset:'0',width:'390px',height:'844px',zIndex:'9999'});document.body.append(box);
  const sources=new Map(),layers=new Map();
  const map={on(){},off(){},getContainer:()=>box,getZoom:()=>17,isStyleLoaded:()=>true,
   getBounds:()=>({getWest:()=>12.49,getEast:()=>12.52,getSouth:()=>41.89,getNorth:()=>41.92}),project:()=>({x:366,y:240}),
   getSource:k=>sources.get(k),addSource:k=>sources.set(k,{setData(){}}),removeSource:k=>sources.delete(k),getLayer:k=>layers.get(k),addLayer:l=>layers.set(l.id,l),removeLayer:k=>layers.delete(k)};
  class Marker{constructor(o){this.el=o.element;Object.assign(this.el.style,{position:'absolute',left:'344px',top:'218px'});}setLngLat(){return this;}addTo(){box.append(this.el);return this;}remove(){this.el.remove();}}
  const now=Date.now()/1000;
  const feature=createBuses({scope:{signal:new window.AbortController().signal},host:{hidden:false,addEventListener(){}},reduced:true,translate:(key,p)=>p?`64 · Destination`:key,
   http:{request:async()=>({ok:true,json:async()=>({availability:'available',stale:false,now,feed_timestamp:now,vehicles:[{id:'edge',code:'64',lat:41.9,lon:12.5,age:1}]})})},delay:()=>0,undelay(){}});
  feature.mount(fn=>fn(map,{maplibre:{Marker}}));feature.setVisible(true);await feature.reload();window.__vehicleFixture=feature;
 },dir);
 const target=page.locator('.vehicle-target');await target.focus();const detail=page.locator('.vehicle-detail');await expect(detail).toBeVisible();
 const bounds=await detail.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(8);expect(bounds.x+bounds.width).toBeLessThanOrEqual(382);
 await page.keyboard.press('Escape');await expect(detail).not.toBeVisible();await page.evaluate(()=>window.__vehicleFixture.dispose());
});

for(const width of [390,1440])test(`bottom service drawer searches and settles at three stops at width ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:844});await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 const drawer=page.locator('#service-drawer'),handle=page.locator('#view-toggle'),query=page.locator('#service-query');
 await expect(drawer).toHaveAttribute('data-snap','compact');await expect(page.locator('#list-count')).not.toHaveText('0');
 await expect(page.locator('#poi-list .poi-item')).toHaveCount(0);
 const map=page.locator('#map'),before=await map.boundingBox();
 await query.fill('orientamento');await expect(drawer).toHaveAttribute('data-snap','half');await expect(page.locator('#poi-list .poi-item')).toHaveCount(1);
 await query.fill('nessun-risultato-xyz');await expect(page.locator('#list-count')).toHaveText('0');
 await query.fill('orientamento');await query.press('Enter');await expect(drawer).toHaveAttribute('data-snap','full');
 await expect(map).toBeVisible();expect(await map.boundingBox()).toEqual(before);
 await handle.focus();await handle.press('Home');await expect(drawer).toHaveAttribute('data-snap','compact');await expect(query).toHaveValue('orientamento');
 await handle.press('ArrowUp');await expect(drawer).toHaveAttribute('data-snap','half');
 await handle.press('End');await expect(drawer).toHaveAttribute('data-snap','full');
 await page.keyboard.press('Escape');await expect(drawer).toHaveAttribute('data-snap','compact');await expect(handle).toBeFocused();
 await page.locator('.drawer-menu').click();await expect(page.locator('#sheet-settings')).toHaveClass(/shown/);
 await page.locator('#sheet-settings [data-close]').click();await expect(page.locator('.drawer-menu')).toBeFocused();
 await expect(query).toHaveValue('orientamento');
 await page.screenshot({path:info.outputPath(`drawer-${width}-compact.png`)});
 const box=await handle.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2,100,{steps:10});await page.mouse.up();
 await expect(drawer).toHaveAttribute('data-snap','full');await page.screenshot({path:info.outputPath(`drawer-${width}-full.png`)});
 await handle.click();await expect(drawer).toHaveAttribute('data-snap','compact');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('device recenter fills the arrow, map movement empties it and clicking returns',async({page})=>{
 await page.addInitScript(()=>{Object.defineProperty(window.navigator,'geolocation',{value:{getCurrentPosition(success){success({coords:{latitude:41.9,longitude:12.5,accuracy:20}});}}});});
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 const arrow=page.locator('#recenter-map');await arrow.click();await expect(arrow).toHaveAttribute('data-centered','true');
 await page.mouse.move(700,200);await page.mouse.down();await page.mouse.move(800,260,{steps:10});await page.mouse.up();
 await expect(arrow).toHaveAttribute('data-centered','false');await arrow.click();await expect(arrow).toHaveAttribute('data-centered','true');
 await expect(page.locator('#loc-status')).toContainText('Posizione rilevata');
});

test('location denial gives a visible explanation and leaves retry available',async({page})=>{
 await page.addInitScript(()=>{Object.defineProperty(window.navigator,'geolocation',{value:{getCurrentPosition(_success,fail){fail({code:1});}}});});
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 await page.locator('#recenter-map').click();await expect(page.locator('#sheet-location')).toHaveClass(/shown/);
 await expect(page.locator('#loc-status')).toContainText('Consenti la posizione');await expect(page.locator('#geo-btn')).toBeEnabled();
 await expect(page.locator('#recenter-map')).toHaveAttribute('data-centered','false');
});

test('bottom drawer adapts to 200% text and keeps Arabic controls usable',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>window.localStorage.setItem('egi-text-zoom','200'));
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=ar');
 const query=page.locator('#service-query'),drawer=page.locator('#service-drawer'),menu=page.locator('.drawer-menu');
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');await expect(query).toHaveAttribute('placeholder','ابحث في الخدمات');
 const box=await drawer.boundingBox(),input=await query.boundingBox(),button=await menu.boundingBox();
 expect(input.x).toBeGreaterThanOrEqual(box.x);expect(input.y+input.height).toBeLessThan(box.y+box.height);
 expect(button.x).toBeGreaterThanOrEqual(box.x);expect(button.x+button.width).toBeLessThanOrEqual(box.x+box.width);
 await page.locator('#view-toggle').press('End');await expect(drawer).toHaveAttribute('data-snap','full');await expect(query).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await menu.click();await expect(page.locator('#sheet-settings')).toHaveClass(/shown/);
});

test('minimal bar uses little space and desktop tools follow the landscape layout',async({page},info)=>{
 await page.route('https://**/*',route=>route.abort());
 for(const width of [390,725,1440]){
  await page.setViewportSize({width,height:844});await page.goto('/map?vista=2d&lang=it');
  const drawer=page.locator('#service-drawer');await expect(page.locator('#list-count')).not.toHaveText('0');
  const bar=await drawer.boundingBox();expect(bar.height).toBeLessThanOrEqual(76);
  expect(844-bar.y-bar.height).toBeLessThanOrEqual(width<=420?28:18);
  await expect(page.locator('#drawer-navigation')).not.toBeVisible();
  if(width===1440){
   expect(bar.x).toBeLessThan(30);expect(bar.width).toBeLessThanOrEqual(422);
   const filters=await page.locator('.map-side-left > [data-sheet="filters"]').boundingBox();
   expect(filters.x).toBeGreaterThan(bar.x+bar.width);expect(Math.abs(filters.y+filters.height/2-bar.y-bar.height/2)).toBeLessThan(6);
   const levels=await page.locator('[data-sheet="layers"]').boundingBox(),mode=await page.locator('#view3d-toggle').boundingBox();
   expect(levels.x).toBeGreaterThan(1300);expect(mode.y).toBeGreaterThan(levels.y+levels.height);
  }
  await page.screenshot({path:info.outputPath(`minimal-bar-${width}.png`)});
 }
});

test('list back steps down one height and X collapses it without clearing search',async({page})=>{
 await openMap(page);const query=page.locator('#service-query'),drawer=page.locator('#service-drawer');
 await query.fill('orientamento');await query.press('Enter');
 await page.locator('#drawer-back').click();await expect(drawer).toHaveAttribute('data-snap','half');
 await page.locator('#drawer-back').click();await expect(drawer).toHaveAttribute('data-snap','compact');await expect(page.locator('#view-toggle')).toBeFocused();
 await query.focus();await expect(drawer).toHaveAttribute('data-snap','half');
 await page.locator('#drawer-close').click();await expect(drawer).toHaveAttribute('data-snap','compact');await expect(query).toHaveValue('orientamento');
 await page.locator('#service-query-clear').click();
 await expect(query).toHaveValue('');
 await expect(drawer).toHaveAttribute('data-snap','compact');
 await expect(page.locator('#service-query-clear')).toBeHidden();
});

test('first wheel expands the service sheet before reading and keeps actions reachable',async({page})=>{
 await page.setViewportSize({width:675,height:662});
 await page.route(/\/api\/public\/services\?/,async route=>{
  const response=await route.fetch(),rows=await response.json();
  rows[0].hours_display.canonical_opening={status:'closed'};
  rows[0].hours_display.days=['lun','mar','mer','gio','ven','sab','dom'].map(day=>({day,label:day,intervals:[
   {opens_raw:'09:00',closes_raw:'12:00',label:'09:00–12:00'},
   {opens_raw:'14:00',closes_raw:'18:00',label:'14:00–18:00'}
  ]}));
  await route.fulfill({response,json:rows});
 });
 await openMap(page);
 await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 const panel=page.locator('#sheet-detail'),header=panel.locator('.service-head');
 const title=header.locator('.service-title');
 const initialSize=await title.evaluate(el=>parseFloat(window.getComputedStyle(el).fontSize));
 await expect(title).toHaveCSS('text-align','center');
 await expect(panel).not.toHaveClass(/detail-expanded/);
 const surface=header.locator('.service-where');
 await surface.hover();
 await page.mouse.wheel(0,120);
 await expect(panel).toHaveClass(/detail-expanded/);
 await expect(panel.locator('#detail-toggle')).toHaveAttribute('aria-expanded','true');
 await expect(header.locator('.service-quick-actions')).toBeVisible();
 expect(await title.evaluate(el=>parseFloat(window.getComputedStyle(el).fontSize))).toBeGreaterThan(initialSize);
 expect(await panel.locator('#detail-body').evaluate(el=>el.scrollTop)).toBe(0);
 await surface.hover();
 await page.mouse.wheel(0,160);
 await expect.poll(()=>panel.locator('#detail-body').evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
 await surface.hover();
 await page.mouse.wheel(0,-1200);
 await expect(header.locator('.service-quick-actions')).toBeVisible();
 await expect(title).toHaveCSS('text-align','center');
 await expect(panel).toHaveClass(/detail-expanded/);
 await panel.locator('[data-jump="orari"]').click();
 const anchorOffset=()=>panel.locator('#detail-anchors').evaluate(nav=>nav.getBoundingClientRect().top-nav.parentElement.getBoundingClientRect().top-document.querySelector('#sheet-detail .sheet-nav-row').offsetHeight);
 await expect.poll(anchorOffset).toBeLessThan(2);
 const week=panel.locator('.hours-week');
 await expect(week).not.toHaveAttribute('open','');
 await week.locator('summary').press('Enter');
 await expect(week).toHaveAttribute('open','');
 await panel.locator('[data-jump="arrivare"]').click();
 await expect(panel.locator('#sec-arrivare .service-directions')).toHaveCount(0);
});

test('service back restores the previous service and place chooser; X dismisses',async({page})=>{
 const second='00000000-0000-0000-0000-000000000009';
 await page.route(/\/api\/public\/services\?/,async route=>{
  const response=await route.fetch(),rows=await response.json(),extra=structuredClone(rows[0]);
  rows[0].place.name='Sede di esempio';
  extra.place.name='Sede di esempio';
  Object.assign(extra,{id:second,name:'Secondo sportello',service_title:'Secondo sportello'});
  await route.fulfill({response,json:[...rows,extra]});
 });
 await page.setViewportSize({width:675,height:662});
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 await page.locator('.place-target').first().click();
 const chooser=page.locator('#sheet-detail');
 await expect(chooser).toHaveClass(/detail-expanded/);
 await expect(chooser.locator('.sheet-head h2')).toHaveText('Sede di esempio');
 await expect(chooser.locator('.place-service-count')).toHaveText('2 servizi');
 const choices=chooser.locator('.place-service-list [data-service-id]');
 await expect(choices).toHaveCount(2);
 expect((await choices.nth(1).boundingBox()).y).toBeGreaterThan((await choices.first().boundingBox()).y);
 await page.locator('#detail-body [data-service-id="'+SERVICE+'"]').click();
 await expect(page.locator('#detail-top .service-title')).toContainText('Sportello orientamento');
 await page.locator('#detail-body [data-service-id="'+second+'"]').click();
 await expect(page.locator('#detail-top .service-title')).toHaveText('Secondo sportello');
 await page.locator('#sheet-detail [data-back-service]').click();await expect(page.locator('#detail-top .service-title')).toContainText('Sportello orientamento');
 await page.locator('#sheet-detail [data-back-service]').click();await expect(page.locator('#detail-body [data-service-id]')).toHaveCount(2);await expect(page.locator('#sheet-detail')).not.toHaveClass(/service-mode/);
 await page.locator('#sheet-detail > .sheet-nav-row [data-close]').click();await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);
 await page.locator('#view-toggle').click();await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 await expect(page.locator('#sheet-detail [data-close-service] img')).toHaveAttribute('src',/close.svg$/);
 await page.locator('#sheet-detail [data-back-service]').click();await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);await expect(page.locator('#list-view')).toBeVisible();
});

test('open header keeps search and menu left of adjacent Back/X on one line',async({page})=>{
 await page.route('https://**/*',route=>route.abort());
 for(const width of [390,725,1440]){
  await page.setViewportSize({width,height:844});await page.goto('/map?vista=2d&lang=it');await page.locator('#view-toggle').click();
  const {query,menu,back,close}=await page.locator('.drawer-search-row').evaluate(row=>Object.fromEntries([['query','.drawer-search'],['menu','.drawer-menu'],['back','#drawer-back'],['close','#drawer-close']].map(([key,selector])=>{const b=row.querySelector(selector).getBoundingClientRect();return [key,{x:b.x,y:b.y,width:b.width,height:b.height}];})));
  expect(query.x+query.width).toBeLessThanOrEqual(menu.x);expect(menu.x+menu.width).toBeLessThanOrEqual(back.x);expect(back.x+back.width).toBeLessThanOrEqual(close.x);
  expect(Math.abs(query.y+query.height/2-close.y-close.height/2)).toBeLessThan(2);expect(Math.abs(back.y-close.y)).toBeLessThan(2);
  await expect(page.locator('#drawer-navigation')).not.toContainText('Lista');
 }
});

test('credits collapse after startup and stay accessible through info and menu',async({page})=>{
 await page.clock.install();
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 await expect(page.locator('.leaflet-control-attribution')).toBeVisible();await expect(page.locator('#map-credits')).toBeVisible({timeout:7000});
 // The shell timer is installed before the catalogue finishes loading. Advance its
 // five-second deadline explicitly instead of racing Playwright's five-second timeout.
 await expect(page.locator('#list-count')).not.toHaveText('0');
 await page.clock.runFor(5000);
 await expect(page.locator('.leaflet-control-attribution')).not.toBeVisible();
 await page.locator('#map-credits').click();await expect(page.locator('#sheet-credits')).toHaveClass(/shown/);
 await expect(page.locator('#credits-active')).toContainText('OpenStreetMap');await expect(page.locator('#sheet-credits')).toContainText('CTRN Regione Lazio');await expect(page.locator('#sheet-credits')).toContainText('CC BY 4.0');
 await page.locator('#sheet-credits [data-close]').click();await page.locator('.drawer-menu').click();await page.locator('.credits-menu').click();await expect(page.locator('#sheet-credits')).toHaveClass(/shown/);
});

test('menu filters and layers use icon close controls; compact surface is translucent and round',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 const surface=await page.locator('#service-drawer').evaluate(el=>({background:window.getComputedStyle(el).backgroundColor,radius:window.getComputedStyle(el).borderRadius}));
 expect(surface.background).toMatch(/0\.58/);expect(parseFloat(surface.radius)).toBe(35);
 for(const name of ['settings','filters','layers']){
  await page.locator('[data-sheet="'+name+'"]').click();const close=page.locator('#sheet-'+name+' .sheet-close');await expect(close.locator('img')).toHaveAttribute('src',/close.svg$/);await expect(close).toHaveText('');await close.click();
 }
});

test('compact search is centered and utility panels share navigation and rounded frames',async({page})=>{
 await page.route('https://**/*',route=>route.abort());
 for(const width of [390,1046,1440]){
  await page.setViewportSize({width,height:844});await page.goto('/map?vista=2d&lang=it');
  await expect(page.locator('#list-count')).not.toHaveText('0');
  const centers=await page.locator('#service-drawer').evaluate(el=>{
   const center=n=>{const b=n.getBoundingClientRect();return b.y+b.height/2;};
   return [center(el),center(el.querySelector('.drawer-search')),center(el.querySelector('.drawer-menu'))];
  });
  expect(Math.abs(centers[0]-centers[1])).toBeLessThan(1);expect(Math.abs(centers[1]-centers[2])).toBeLessThan(1);
  for(const name of ['settings','filters','location','layers']){
   await page.locator('[data-sheet="'+name+'"]').click();const panel=page.locator('#sheet-'+name);
   const back=panel.locator('[data-panel-back]'),close=panel.locator('.sheet-close');
   await expect(back).toBeVisible();await expect(panel).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');const b=await back.boundingBox(),c=await close.boundingBox();
   expect(Math.abs(b.y-c.y)).toBeLessThan(1);expect(b.x+b.width).toBeLessThanOrEqual(c.x);
   const frame=await panel.evaluate(el=>({width:el.getBoundingClientRect().width,radius:window.getComputedStyle(el).borderBottomLeftRadius,overflow:window.getComputedStyle(el).overflow}));
   expect(frame.radius).toBe('24px');expect(frame.overflow).toBe('hidden');if(width>=960)expect(frame.width).toBe(420);
   if(name==='location'){
    const status=await panel.locator('#loc-status').boundingBox(),geo=await panel.locator('#geo-btn').boundingBox();
    expect(Math.abs(status.y-geo.y)).toBeLessThan(1);expect(status.x+status.width).toBeLessThan(geo.x);
    expect((await panel.boundingBox()).height).toBeLessThan(450);
    await expect(panel.locator('.source-note,#origin-transit')).toHaveCount(0);
   }
   await back.click();await expect(panel).not.toHaveClass(/shown/);
  }
 }
});

test('utility back restores menu and its language subpage before returning to the map',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 await page.locator('.drawer-menu').click();await page.locator('.credits-menu').click();
 await page.locator('#sheet-credits [data-panel-back]').click();await expect(page.locator('#sheet-settings')).toHaveClass(/shown/);await expect(page.locator('.credits-menu')).toBeFocused();
 await page.locator('[data-sub="language"]').click();await page.locator('#sheet-settings [data-panel-back]').click();
 await expect(page.locator('[data-sub="language"]')).toBeVisible();
 await page.locator('#sheet-settings [data-panel-back]').click();await expect(page.locator('#sheet-settings')).not.toHaveClass(/shown/);await expect(page.locator('.drawer-menu')).toBeFocused();
});

test('service headers and actions do not overlap through resize and compact scroll',async({page},info)=>{
 await openMap(page);await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 for(const width of [320,390,725,959,1046,1440]){
  await page.setViewportSize({width,height:844});
  await expect(page.locator('#sheet-detail')).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  for(const scroll of [0,150]){
   await page.locator('#detail-body').evaluate((el,y)=>{el.scrollTop=y;el.dispatchEvent(new window.Event('scroll'));},scroll);
   const geometry=await page.locator('#detail-top').evaluate(el=>{
    const rect=n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom};};
    return {frame:rect(el),title:rect(el.querySelector('.service-title')),row:rect(el.querySelector('.service-quick-actions')),actions:[...el.querySelectorAll('.service-head-actions button')].map(rect)};
   });
   if(scroll===0)expect(geometry.row.top).toBeGreaterThanOrEqual(geometry.title.bottom-1);
   for(let i=0;i<geometry.actions.length;i++){
    const a=geometry.actions[i];expect(a.left).toBeGreaterThanOrEqual(geometry.frame.left);expect(a.right).toBeLessThanOrEqual(geometry.frame.right);
    for(const b of geometry.actions.slice(i+1))expect(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top).toBe(false);
   }
  }
  await page.screenshot({path:info.outputPath(`service-header-${width}.png`)});
 }
 await page.locator('#sheet-detail [data-close-service]').click();
 expect(await page.locator('.sheet:not(.shown)').evaluateAll(els=>els.every(el=>window.getComputedStyle(el).visibility==='hidden'))).toBe(true);
 await expect(page.locator('#service-drawer')).toBeVisible();
});

test('a station opens departures in the shared half sheet and late replies cannot reopen it',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await page.route('https://**/*',route=>route.abort());
 await localLayersFixture(page);
 const station={type:'Feature',geometry:{type:'Point',coordinates:[12.54,41.92]},properties:{kind:'station',transport_type:'metro',name:'Eur Magliana',stop_ids:['test-stop'],routes:[{route_id:'MB',code:'B',mode:'metro'}]}};
 await page.route('**/api/preview/transport',route=>route.fulfill({json:{availability:'available',features:[station],service_date:'2026-12-02',refresh:{},manifest:{}}}));
 let release;let delayed=false;
 await page.route('**/api/preview/transit/departures?**',async route=>{
  if(delayed)await new Promise(resolve=>{release=resolve;});
  await route.fulfill({json:{availability:'available',departures:[{route_id:'MB',code:'B',mode:'metro',headsign:'Laurentina',times:[{time:'20:10',in_min:4}]}],alerts:[],now:'20:06'}});
 });
 await page.goto('/map?vista=2d&lang=it');await page.locator('[data-sheet="layers"]').click();await page.locator('#transport-toggle').click();await page.locator('#sheet-layers [data-close]').click();
 const stop=page.locator('.tl-icon').filter({has:page.locator('.tl-station')}).first();await stop.click();
 const panel=page.locator('#sheet-transit');await expect(panel).toHaveClass(/shown/);await expect(page.locator('#transit-toggle')).toHaveAttribute('aria-label','Espandi o riduci la scheda trasporti');await expect(page.locator('#transit-title')).toHaveText('Eur Magliana');await expect(page.locator('#transit-body')).toContainText('Laurentina');await expect(page.locator('#transit-body')).toContainText('20:10');
 await expect(page.locator('.leaflet-popup')).toHaveCount(0);await expect(page.locator('#service-drawer')).not.toBeVisible();
 await expect(page.locator('.leaflet-top.leaflet-left')).not.toBeVisible();
 await page.locator('#transit-toggle').click();await expect(panel).toHaveClass(/detail-expanded/);await page.screenshot({path:info.outputPath('transport-sheet-mobile.png')});
 await panel.locator('[data-panel-back]').click();await expect(panel).not.toHaveClass(/shown/);
 delayed=true;await stop.click();await expect(page.locator('#transit-body')).toContainText('Carico');await panel.locator('[data-close]').click();
 await expect.poll(()=>Boolean(release)).toBe(true);release();await expect(panel).not.toHaveClass(/shown/);await expect(page.locator('#service-drawer')).toBeVisible();
});

test('dragging a closed drawer reveals results immediately and settles on an open stop',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 await expect(page.locator('#list-count')).not.toHaveText('0');
 const handle=await page.locator('#view-toggle').boundingBox();const x=handle.x+handle.width/2,y=handle.y+handle.height/2;
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y-100,{steps:10});
 await expect(page.locator('#list-view')).toBeVisible();await expect(page.locator('#poi-list .poi-item').first()).toBeVisible();
 expect(await page.locator('#service-drawer').evaluate(el=>parseFloat(window.getComputedStyle(el).borderTopLeftRadius))).toBeLessThan(40);
 await page.mouse.up();await expect(page.locator('#service-drawer')).toHaveAttribute('data-snap','half');
 await page.locator('#drawer-close').click();await expect(page.locator('#service-drawer')).toHaveAttribute('data-snap','compact');
 await page.locator('#view-toggle').click();
 const samples=await page.locator('#service-drawer').evaluate(async el=>{
  const values=[];for(let i=0;i<20;i++){await new Promise(window.requestAnimationFrame);const b=el.getBoundingClientRect();const style=window.getComputedStyle(el);values.push({height:b.height,radius:parseFloat(style.borderTopLeftRadius)});}return values;
 });
 expect(samples.every(s=>s.radius<=s.height/2+1)).toBe(true);
});

test('trackpad over a service header scrolls content and its handle supports drag both ways',async({page})=>{
 await page.setViewportSize({width:996,height:741});await openMap(page);await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 const panel=page.locator('#sheet-detail'),body=page.locator('#detail-body'),handle=page.locator('#detail-toggle');
 await expect(panel).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
 await page.locator('.service-title').hover();await page.mouse.wheel(0,180);
 await expect.poll(()=>body.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
 const drag=async delta=>{const b=await handle.boundingBox();const x=b.x+b.width/2,y=b.y+b.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+delta,{steps:12});await page.mouse.up();};
 expect((await handle.boundingBox()).height).toBeGreaterThanOrEqual(44);
 await drag(-100);await expect(panel).toHaveClass(/detail-expanded/);await expect(handle).toHaveAttribute('aria-expanded','true');
 await expect.poll(async()=>(await panel.boundingBox()).height).toBeGreaterThan(620);
 await drag(90);await expect(panel).not.toHaveClass(/detail-expanded/);await expect(handle).toHaveAttribute('aria-expanded','false');
 await page.setViewportSize({width:390,height:844});await handle.press('End');await expect(panel).toHaveClass(/detail-expanded/);await handle.press('Home');await expect(panel).not.toHaveClass(/detail-expanded/);
});

test('scrolling over quick actions expands a narrow service sheet and keeps the larger title stable',async({page})=>{
 await page.setViewportSize({width:675,height:662});await openMap(page);
 await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 const panel=page.locator('#sheet-detail'),body=panel.locator('#detail-body');
 const title=panel.locator('.service-title'),directions=panel.locator('.service-quick-actions summary');
 await expect(panel).not.toHaveClass(/detail-expanded/);
 const previewSize=await title.evaluate(el=>parseFloat(window.getComputedStyle(el).fontSize));
 await directions.hover();await page.mouse.wheel(0,120);
 await expect(panel).toHaveClass(/detail-expanded/);
 const expandedSize=await title.evaluate(el=>parseFloat(window.getComputedStyle(el).fontSize));
 expect(expandedSize).toBeGreaterThan(previewSize);
 await expect(directions).toBeInViewport();
 expect(await body.evaluate(el=>el.scrollTop)).toBe(0);
 await title.hover();await page.mouse.wheel(0,220);
 await expect.poll(()=>body.evaluate(el=>el.scrollTop)).toBeGreaterThan(24);
 expect(await title.evaluate(el=>parseFloat(window.getComputedStyle(el).fontSize))).toBe(expandedSize);
 await expect(directions).toBeVisible();
});

test('credits sit beside the city name and mobile position tools share one surface',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 await expect(page.locator('#map-credits')).toBeVisible({timeout:7000});
 for(const width of [390,816,996]){
  await page.setViewportSize({width,height:741});
  const city=await page.locator('.map-topbar').evaluate(el=>{
   const box=n=>{const b=n.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};
   return {frame:box(el),name:box(el.querySelector('#city-label')),info:box(el.querySelector('#map-credits'))};
  });
  expect(Math.abs(city.info.y+city.info.height/2-city.name.y-city.name.height/2)).toBeLessThan(1);
  expect(city.info.x).toBeGreaterThanOrEqual(city.name.x+city.name.width);expect(city.info.y).toBeLessThan(150);
  const group=await page.locator('.map-side-right').evaluate(el=>({background:window.getComputedStyle(el).backgroundColor,children:[...el.querySelectorAll('.control-icon,.recenter-btn')].map(n=>window.getComputedStyle(n).backgroundColor)}));
  expect(group.background).not.toBe('rgba(0, 0, 0, 0)');expect(group.children.every(c=>c==='rgba(0, 0, 0, 0)')).toBe(true);
 }
 await page.locator('#map-city-picker summary').click();
 await expect(page.locator('#map-city-options .row').first()).toBeVisible();
 await page.locator('#map-city-picker summary').press('Escape');
 await expect(page.locator('#map-city-picker')).not.toHaveAttribute('open','');
 await page.locator('#map-credits').click();await expect(page.locator('#sheet-credits')).toHaveClass(/shown/);
 await page.locator('#sheet-credits [data-close]').click();
 await page.locator('[data-sheet="settings"]').click();
 await expect(page.getByRole('link',{name:'duck-spaghetti'})).toHaveAttribute('href','https://github.com/duck-spaghetti');
});

test('sheet grips match the service list while navigation stays usable and desktop detail opens at the side',async({page},info)=>{
 await page.setViewportSize({width:996,height:741});await openMap(page);await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 const panel=page.locator('#sheet-detail');await expect(panel).toHaveClass(/detail-expanded/);
 expect((await panel.boundingBox()).width).toBe(420);expect((await panel.boundingBox()).x).toBe(24);
 await expect.poll(async()=>(await panel.boundingBox()).height).toBeGreaterThan(620);expect((await panel.boundingBox()).height).toBeLessThan(640);
 for(const width of [320,390,725,996]){
  await page.setViewportSize({width,height:844});
  const layout=await panel.evaluate(el=>{
   const box=n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height,center:b.y+b.height/2};};
   return {panel:box(el),row:box(el.querySelector('.sheet-nav-row')),grip:box(el.querySelector('#detail-toggle')),buttons:[...el.querySelectorAll('.sheet-nav-row .icon-action')].map(box),bookmark:box(el.querySelector('#detail-bar [data-favorite-id]')),category:box(el.querySelector('.category-badge'))};
  });
  for(const button of layout.buttons){expect(button.top-layout.panel.top).toBeGreaterThanOrEqual(8);expect(button.width).toBeGreaterThanOrEqual(44);expect(button.left).toBeGreaterThanOrEqual(layout.grip.right-1);}
  expect(layout.bookmark.top).toBeGreaterThanOrEqual(layout.row.bottom);expect(layout.category.top).toBeGreaterThanOrEqual(layout.row.bottom);
  expect(layout.grip.width).toBeGreaterThanOrEqual(44);expect(layout.grip.height).toBeGreaterThanOrEqual(44);
  const grip=await panel.locator('.grabber').evaluate(el=>({width:el.offsetWidth,height:el.offsetHeight,top:el.getBoundingClientRect().top-el.closest('.sheet').getBoundingClientRect().top,color:window.getComputedStyle(el).backgroundColor}));
  const reference=await page.locator('.drawer-grip').evaluate(el=>({width:el.offsetWidth,height:el.offsetHeight,color:window.getComputedStyle(el).backgroundColor}));
  expect(grip).toEqual({...reference,top:8});await page.screenshot({path:info.outputPath(`navigation-grip-row-${width}.png`)});
 }
 await panel.locator('[data-close-service]').click();await page.locator('#drawer-close').click();
 for(const name of ['filters','settings','location','layers']){
  await page.locator('[data-sheet="'+name+'"]').click();const sheet=page.locator('#sheet-'+name);
  await expect(sheet).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  const rows=await sheet.evaluate(el=>{
   const grip=el.querySelector('.sheet-nav-row .grabber').getBoundingClientRect(),back=el.querySelector('[data-panel-back]').getBoundingClientRect(),title=el.querySelector('.sheet-head h2').getBoundingClientRect();
   const reference=document.querySelector('.drawer-grip'),style=window.getComputedStyle(el.querySelector('.grabber'));
   return {matched:grip.width===reference.offsetWidth && grip.height===reference.offsetHeight && grip.top-el.getBoundingClientRect().top===8 && style.backgroundColor===window.getComputedStyle(reference).backgroundColor,titleBelow:title.y>=back.bottom};
  });expect(rows.matched).toBe(true);expect(rows.titleBelow).toBe(true);await sheet.locator('[data-close]').click();
 }
 await page.setViewportSize({width:390,height:844});await page.locator('#view-toggle').click();await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();await expect(panel).not.toHaveClass(/detail-expanded/);
});


test('service preview prioritizes contacts and footer separates lists from quick favorites',async({page},info)=>{
 await page.route(/\/api\/public\/services\?/,async route=>{
  const response=await route.fetch(),rows=await response.json();
  rows[0].contacts=[{type:'website',value:'https://example.org'},{type:'email',value:'help@example.org'},{type:'phone',value:'06123456'},{type:'phone',value:'06999999'}];
  await route.fulfill({response,json:rows});
 });
 await page.setViewportSize({width:390,height:844});await openMap(page);
 await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 const panel=page.locator('#sheet-detail'),quick=panel.locator('.service-quick-actions');
 await expect(quick.locator(':scope > *')).toHaveCount(2);
 await expect(quick.locator(':scope > a')).toHaveText(['Chiama']);
 await expect(quick.locator('.phone')).toHaveAttribute('href','tel:06123456');
 await expect(quick.locator('.email')).toHaveCount(0);
 const favorite=panel.locator('[data-favorite-quick]');await expect(favorite).toHaveAttribute('aria-pressed','false');
 await favorite.click();await expect(favorite).toHaveAttribute('aria-pressed','true');await expect(page.locator('dialog[open]')).toHaveCount(0);
 await panel.locator('[data-add-to-list]').click();await saveTo(page,'new','Solo lista');
 await favorite.click();await expect(favorite).toHaveAttribute('aria-pressed','false');
 await panel.locator('[data-service-options]').click();
 const menu=page.locator('.service-options-dialog .service-more-options');await expect(menu).toBeVisible();
 await menu.locator('.service-directions > summary').click();
 const popup=await page.locator('.service-options-dialog').boundingBox();expect(popup.y).toBeGreaterThanOrEqual(0);expect(popup.y+popup.height).toBeLessThanOrEqual(page.viewportSize().height);
 await menu.locator('.service-directions > summary').click();
 await expect(menu.locator('.website')).toHaveAttribute('href','https://example.org');
 await expect(menu.locator('.phone')).toContainText('06123456');await expect(menu.locator('.email')).toContainText('help@example.org');await expect(menu.locator('.website')).toContainText('https://example.org');
 await expect(panel.locator('.service-end-actions .report-error')).toHaveAttribute('href',/issue=error/);
 await expect(menu.getByRole('button',{name:'Gestisci questo servizio In arrivo'})).toBeDisabled();
 await expect(panel.locator('.service-summary-label')).toHaveText(['Orario']);
 await expect(menu.getByRole('button',{name:'Aggiungi foto In arrivo'})).toBeDisabled();
 await page.screenshot({path:info.outputPath('service-options-mobile.png')});
 await page.keyboard.press('Escape');await expect(menu).not.toBeVisible();await expect(panel).toHaveClass(/shown/);
 await expect(panel.locator('[data-service-options]')).toBeFocused();
 await page.screenshot({path:info.outputPath('service-preview-mobile.png')});
 await page.setViewportSize({width:996,height:741});await page.screenshot({path:info.outputPath('service-preview-desktop.png')});
});


test('service hides missing actions and distance, shares a clean link and opens directions without reflow',async({page},info)=>{
 await page.addInitScript(()=>{
  Object.defineProperty(window.navigator,'share',{value:undefined,configurable:true});
  Object.defineProperty(window.navigator,'clipboard',{value:{writeText:async text=>{window.sharedLink=text;}},configurable:true});
 });
 await page.route(/\/api\/public\/services\?/,async route=>{
  const response=await route.fetch(),rows=await response.json();
  rows[0].service_title='Scuola di italiano';rows[0].contacts=[{type:'phone',value:'06123456'}];
  await route.fulfill({response,json:rows});
 });
 await page.setViewportSize({width:390,height:844});await openMap(page);
 await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 const panel=page.locator('#sheet-detail'),header=panel.locator('.service-head');
 await expect(header.locator('.service-identity .category-badge img')).toBeVisible();
 await expect(header.locator('.service-subtitle')).toContainText('Scuola di italiano');
 await expect(panel.locator('.service-list-add')).toHaveText('＋');
 const toolbar=panel.locator('.service-toolbar'),barBox=await toolbar.boundingBox(),sheetBox=await panel.boundingBox();
 expect(barBox.width).toBeLessThan(sheetBox.width-32);expect(Math.abs(barBox.x+barBox.width/2-sheetBox.x-sheetBox.width/2)).toBeLessThan(1);
 await expect(panel.locator('.service-list-add')).toHaveCSS('border-top-width','0px');
 await expect(panel.locator('.service-summary-label')).toHaveText(['Orario']);
 for(const width of [320,390,675,996]){
  await page.setViewportSize({width,height:844});
  await expect(panel).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  const summary=panel.locator('.service-summary'),before=await summary.evaluate(el=>el.offsetTop);
  await header.locator('.service-directions > summary').click();
  const after=await summary.evaluate(el=>el.offsetTop),popup=await header.locator('.service-directions-options').boundingBox(),frame=await panel.boundingBox();
  expect(after).toBe(before);expect(popup.x).toBeGreaterThanOrEqual(frame.x);expect(popup.x+popup.width).toBeLessThanOrEqual(frame.x+frame.width);
  await page.keyboard.press('Escape');
 }
 await panel.locator('[data-share-service]').click();
 const shared=new URL(await page.evaluate(()=>window.sharedLink));
 expect(shared.pathname).toBe('/map');expect(shared.searchParams.get('servizio')).toBe(SERVICE);expect([...shared.searchParams.keys()].sort()).toEqual(['lang','servizio']);
 await panel.locator('[data-service-options]').click();
 await expect(page.locator('.service-options-dialog .service-more-options .phone')).toBeVisible();
 await expect(page.locator('.service-options-dialog .service-more-options')).not.toContainText('Mail');await expect(page.locator('.service-options-dialog .service-more-options')).not.toContainText('Sito web');
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:info.outputPath('service-identity-and-actions.png')});
 await page.evaluate(()=>{Object.defineProperty(window.navigator,'clipboard',{value:{writeText:async()=>{throw new Error('denied');}},configurable:true});});
 await panel.locator('[data-share-service]').click();await expect(page.locator('dialog[open] input')).toHaveValue(shared.href);
 await page.locator('dialog[open] button').click();await expect(panel.locator('[data-share-service]')).toBeFocused();
 await panel.locator('[data-add-to-list]').click();const picker=page.locator('dialog[open]');
 await picker.locator('select').selectOption('new');await expect(picker.locator('input[name="name"]')).toBeVisible();
 await page.screenshot({path:info.outputPath('list-picker-mobile.png')});
 await page.setViewportSize({width:675,height:741});await page.screenshot({path:info.outputPath('list-picker-tablet.png')});
 await picker.locator('[data-cancel]').click();await expect(panel.locator('[data-add-to-list]')).toBeFocused();
});


test('short mobile preview shows centered summary and scroll pins sections before restoring the header',async({page},info)=>{
 await page.addInitScript(()=>{Object.defineProperty(window.navigator,'geolocation',{value:{getCurrentPosition(success){success({coords:{latitude:41.91,longitude:12.51,accuracy:20}});}}});});
 await page.route(/\/api\/public\/services\?/,async route=>{
  const response=await route.fetch(),rows=await response.json();rows[0].service_title='Scuola di italiano';rows[0].hours_display.canonical_opening={status:'closed'};rows[0].hours_display.days=['lun','mar','mer','gio','ven','sab','dom'].map(day=>({day,label:day,state:'closed',intervals:[]}));await route.fulfill({response,json:rows});
 });
 for(const [width,height] of [[320,568],[390,667],[675,741]]){
  await page.setViewportSize({width,height});await openMap(page);await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
  const panel=page.locator('#sheet-detail'),summary=panel.locator('.service-summary'),bar=panel.locator('#detail-bar');
  await expect(panel).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  await expect.poll(async()=>{const a=await summary.boundingBox(),b=await bar.boundingBox();return a.y+a.height<=b.y;}).toBe(true);
  expect(await summary.locator('.service-summary-cell').evaluateAll(cells=>cells.every(el=>window.getComputedStyle(el).textAlign==='center' && window.getComputedStyle(el).alignItems==='center'))).toBe(true);
  if(width===320 && await summary.locator('.service-summary-cell').count()===3){const last=await summary.locator('.service-summary-cell').last().boundingBox(),frame=await summary.boundingBox();expect(Math.abs(last.x+last.width/2-frame.x-frame.width/2)).toBeLessThan(1);}
  const address=await panel.locator('.service-head > .service-where').boundingBox(),actions=await panel.locator('.service-quick-actions').boundingBox();expect(address.y+address.height).toBeLessThanOrEqual(actions.y);
  const toolbar=await panel.locator('.service-toolbar').boundingBox();expect(toolbar.width).toBeLessThan(190);expect(toolbar.height).toBeLessThan(48);
  await page.screenshot({path:info.outputPath(`summary-initial-${width}.png`)});
  await panel.locator('#detail-toggle').press('End');await expect(panel).toHaveClass(/detail-expanded/);
  const body=panel.locator('#detail-body'),anchors=panel.locator('#detail-anchors');
  await body.evaluate(el=>{el.scrollTop=document.getElementById('detail-top').offsetHeight+100;});
  await expect.poll(()=>body.evaluate(el=>el.scrollTop-document.getElementById('detail-top').offsetHeight)).toBeGreaterThan(0);
  await expect(panel.locator('.service-title')).not.toBeInViewport();
  await expect(panel.locator('.service-quick-actions')).not.toBeInViewport();
  await expect(anchors).toBeInViewport();
  await expect.poll(()=>anchors.evaluate(el=>Math.abs(el.getBoundingClientRect().top-el.parentElement.getBoundingClientRect().top-document.querySelector('#sheet-detail .sheet-nav-row').offsetHeight))).toBeLessThan(1);
  await page.screenshot({path:info.outputPath(`sections-scrolled-${width}.png`)});
  await body.evaluate(el=>{const target=document.getElementById('sec-orari');el.scrollTop+=target.getBoundingClientRect().top-el.getBoundingClientRect().top-document.getElementById('detail-anchors').offsetHeight-document.querySelector('#sheet-detail .sheet-nav-row').offsetHeight-20;});
  await expect(anchors.locator('[data-jump="orari"]')).toHaveClass(/on/);
  await body.evaluate(el=>{el.scrollTop=0;});
  await expect(panel.locator('.service-title')).toBeInViewport();
  await expect(panel.locator('.service-identity .category-badge span')).toBeVisible();
  await expect(panel.locator('.service-subtitle')).toBeVisible();
  await expect(panel.locator('.service-quick-actions')).toBeInViewport();await expect(summary).toBeInViewport();
 }
 await page.locator('#sheet-detail [data-close-service]').click();await page.locator('#recenter-map').click();
 await expect(page.locator('#loc-status')).toContainText('Posizione rilevata');
 await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 await expect(page.locator('#sheet-detail')).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
 const centered=await page.locator('#detail-top .service-distance').evaluate(el=>{const a=el.getBoundingClientRect(),b=el.parentElement.getBoundingClientRect();return Math.abs(a.x+a.width/2-b.x-b.width/2);});expect(centered).toBeLessThan(1);
 await page.screenshot({path:info.outputPath('summary-with-distance.png')});
});

test('overlapping Leaflet pins keep the second service open after the fan closes',async({page},info)=>{
 const second='00000000-0000-0000-0000-000000000009';
 await page.route(/\/api\/public\/services\?/,async route=>{
  const response=await route.fetch(),rows=await response.json(),extra=structuredClone(rows[0]);
  Object.assign(extra,{id:second,name:'Secondo sportello sovrapposto',service_title:'Secondo sportello sovrapposto',place_id:'second-place'});
  extra.place={...extra.place,id:'second-place',address:'Via distinta, 2, Roma'};
  const separate=structuredClone(extra);Object.assign(separate,{id:'00000000-0000-0000-0000-000000000010',name:'Sede distinta vicina',service_title:'Sede distinta vicina',place_id:'separate-place'});
  separate.place={...separate.place,id:'separate-place',address:'Via distinta, 3, Roma',geometry:structuredClone(separate.place.geometry)};separate.place.geometry.coordinates[0]+=.0007;
  await route.fulfill({response,json:[rows[0],extra,separate]});
 });
 await page.route('https://**/*',route=>route.abort());
 await page.goto('/map?lang=it&vista=2d');
 // Focus through the service drawer to reach the individual-pin zoom using real controls.
 await page.locator('#view-toggle').click();
 await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 const sheet=page.locator('#sheet-detail');await expect(sheet).toHaveClass(/shown/);
 await sheet.locator('[data-close-service]').click();
 await page.locator('#view-toggle').press('Home');
 await expect(page.locator('.leaflet-marker-pane .place-target')).toHaveCount(3);
 await page.locator('.leaflet-marker-pane .place-target').last().click();
 const fan=page.locator('.place-fan');await expect(fan).toBeVisible();
 await expect(fan.locator('.place-fan-pin')).toHaveCount(2);
 await expect(fan.locator('.place-fan-caption').first()).toBeVisible();
 const fanPin=fan.locator('.place-fan-pin').first();
 await expect(fanPin).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(fanPin).toHaveCSS('box-shadow','none');
 await expect(fanPin).toHaveCSS('width','44px');await expect(fanPin.locator('.place-dot')).toHaveCSS('width','30px');
 await expect(fan).not.toContainText('Sede distinta vicina');
 await fan.getByRole('button',{name:/Secondo sportello sovrapposto/}).click();
 await expect(fan).toHaveCount(0);
 await expect(sheet).toHaveClass(/shown/);
 await expect(sheet.locator('.service-title')).toHaveText('Secondo sportello sovrapposto');
 // Allow the selection render and subsequent browser frames to finish before checking persistence.
 await sheet.evaluate(()=>new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve))));
 await expect(sheet).toHaveClass(/shown/);
 await expect(sheet.locator('[data-add-to-list]')).toHaveAttribute('data-add-to-list',second);
 await expect(page.locator('.detail-overlap-hidden')).toHaveCount(1);
 await expect(page.getByRole('button',{name:/Sede distinta vicina:/})).toBeVisible();
 await expect(page.locator('.detail-overlap-hidden .place-target')).toHaveJSProperty('inert',true);
 await sheet.locator('[data-close-service]').click();await expect(page.locator('.detail-overlap-hidden')).toHaveCount(0);
 await page.screenshot({path:info.outputPath('overlapping-second-service.png')});
});

test('local layer fixture renders both server controls and bootstrap consistently',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d');
 expect(await page.evaluate(()=>window.EGI_MAP_CONTEXT.localLayers)).toBe(false);
 const controls=page.locator('#transport-toggle,#cycle-toggle,#transport-modes input');
 await expect(controls).toHaveCount(6);
 for(const control of await controls.all())await expect(control).toBeDisabled();
 await localLayersFixture(page);await page.reload();
 expect(await page.evaluate(()=>window.EGI_MAP_CONTEXT.localLayers)).toBe(true);
 for(const control of await controls.all())await expect(control).toBeEnabled();
});

for (const label of ['v0.2.0', 'v0.2.0.dev0+g0ab9a34ba4e4.dirty · sviluppo']) for(const zoom of [100,200]) {
 test('location sheet stays below the actual header after settling '+label+' text '+zoom,async({page},info)=>{
  await page.setViewportSize({width:320,height:568});
  await page.addInitScript(value=>window.localStorage.setItem('egi-text-zoom',String(value)),zoom);
  await page.route(/\/map\?/,async route=>{
   const response=await route.fetch(),html=await response.text();
   const body=html.replace(/(class="map-brand-caption"[\s\S]*?<small>)[^<]*(<\/small>)/,(_,start,end)=>start+label+end);
   expect(body).toContain(label);await route.fulfill({response,body});
  });
  await openMap(page);await expect(page.locator('.map-brand-caption small')).toHaveText(label);await page.locator('[data-sheet="location"]').click();
  const panel=page.locator('#sheet-location');await page.locator('#location-toggle').press('End');
  for(const width of [320,470,1440]){
   await page.setViewportSize({width,height:568});
   await panel.evaluate(async el=>{await Promise.all(el.getAnimations().filter(a=>Number.isFinite(a.effect.getComputedTiming().iterations)).map(a=>a.finished.catch(()=>{})));await new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve)));});
   const geometry=await panel.evaluate(el=>({navTop:el.querySelector('[data-close]').getBoundingClientRect().top,
    panelTop:el.getBoundingClientRect().top,headerBottom:document.querySelector('.map-topbar').getBoundingClientRect().bottom,
    height:el.getBoundingClientRect().height,maxHeight:window.getComputedStyle(el).maxHeight}));
   await info.attach('settled-header-geometry-'+width,{body:JSON.stringify(geometry),contentType:'application/json'});
   expect(geometry.navTop).toBeGreaterThanOrEqual(geometry.headerBottom);
   if(zoom===200&&width===320){
    await expect(panel.locator('.location-body')).toHaveCSS('overflow-y','auto');
    for(const id of ['pick-reference-location','clear-reference']){
     const action=panel.locator('#'+id);await action.scrollIntoViewIfNeeded();await expect(action).toBeInViewport();
     expect(await action.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    }
   }
   await page.screenshot({path:info.outputPath('location-header-'+width+'.png')});
  }
 });
}

for(const viewport of [{width:470,height:662},{width:390,height:844},{width:320,height:568}]){
 test('location autocomplete reserves space and caps results '+viewport.width,async({page})=>{
  await page.setViewportSize(viewport);await catalogueFixture(page);
  await page.route('**/api/address-catalog/v1/suggest',async route=>{
   const body=route.request().postDataJSON();
   await route.fulfill({json:{input_revision:body.input_revision,suggestions:Array.from({length:10},(_,i)=>({kind:'street',street_id:String(i),label:'Via di esempio con un nome molto lungo che va su due righe '+i,address:{street:'Via di esempio '+i}}))}});
  });
  await openMap(page);await page.locator('[data-sheet="location"]').click();
  const panel=page.locator('#sheet-location'),input=page.locator('#addr-input');
  await input.fill('via');await expect(panel.locator('[role="option"]')).toHaveCount(5);
  await page.locator('#location-toggle').press('End');await expect(panel).toHaveClass(/detail-expanded/);
  await input.fill('via esempio');await expect(panel.locator('[role="listbox"]')).toBeVisible();
  const dimensions=await panel.evaluate(el=>{
   const menu=el.querySelector('[role="listbox"]').getBoundingClientRect(),button=el.querySelector('#pick-reference-location').getBoundingClientRect();
   const nav=el.querySelector('[data-close]').getBoundingClientRect(),header=document.querySelector('.map-topbar')||document.querySelector('header');
   return {overlap:menu.top<button.bottom&&menu.bottom>button.top,panelTop:el.getBoundingClientRect().top,navTop:nav.top,headerBottom:header?.getBoundingClientRect().bottom||0,menuBottom:menu.bottom};
  });
  const rows=await panel.locator('[role="option"]').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().height));
  const field=await input.boundingBox(),menu=await panel.locator('[role="listbox"]').boundingBox();
  expect(Math.abs(menu.y-field.y-field.height)).toBeLessThan(1);expect(Math.abs(menu.width-field.width)).toBeLessThan(1);
  expect(menu.height).toBeLessThanOrEqual(rows.reduce((a,b)=>a+b,0)+2);
  const gaps=await panel.locator('[role="option"]').evaluateAll(els=>els.slice(1).map((el,i)=>el.getBoundingClientRect().top-els[i].getBoundingClientRect().bottom));
  expect(gaps.every(gap=>Math.abs(gap)<1)).toBe(true);expect(menu.height-rows.reduce((a,b)=>a+b,0)).toBeLessThan(3);
  await expect(page.locator('#pick-reference-location')).toBeInViewport();await expect(page.locator('#clear-reference')).toBeInViewport();
  await expect(page.locator('#address-search-status')).toHaveClass(/visually-hidden/);
  expect(dimensions.overlap).toBe(false);expect(dimensions.panelTop).toBeGreaterThanOrEqual(0);expect(dimensions.navTop).toBeGreaterThanOrEqual(dimensions.headerBottom);
  await input.fill('via');await expect(input).toHaveAttribute('aria-expanded','true');await input.press('ArrowDown');await expect(input).toHaveAttribute('aria-activedescendant','address-option-0');
  await input.press('Escape');await expect(panel.locator('[role="listbox"]')).not.toBeVisible();
  await page.locator('#pick-reference-location').scrollIntoViewIfNeeded();await expect(page.locator('#pick-reference-location')).toBeInViewport();
  await input.fill('via nuova');await expect(panel.locator('[role="listbox"]')).toBeVisible();await panel.locator('[data-close]').click();await expect(panel).not.toHaveClass(/shown/);
 });
}

test('standalone expanded service goes back to preview while list selection returns to list',async({page})=>{
 await page.setViewportSize({width:470,height:662});await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it&servizio='+SERVICE);
 const panel=page.locator('#sheet-detail');await expect(panel).toHaveClass(/shown/);
 await page.locator('#detail-toggle').press('End');await expect(panel).toHaveClass(/detail-expanded/);
 await panel.locator('[data-back-service]').click();await expect(panel).toHaveClass(/shown/);await expect(panel).not.toHaveClass(/detail-expanded/);
 await panel.locator('[data-close-service]').click();await page.locator('#view-toggle').click();
 await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();await page.locator('#detail-toggle').press('End');
 await panel.locator('[data-back-service]').click();await expect(panel).not.toHaveClass(/shown/);await expect(page.locator('#poi-list .poi-item').first()).toBeVisible();
 await page.locator('.place-target').first().press('Enter');await expect(panel).toHaveClass(/shown/);await page.locator('#detail-toggle').press('End');await panel.locator('[data-back-service]').click();await expect(panel).toHaveClass(/shown/);await expect(panel).not.toHaveClass(/detail-expanded/);
});

test('different canonical IDs with identical fixed-site evidence reuse service list rows in the site chooser',async({page},info)=>{
 await page.route(/\/api\/public\/services\?/,async route=>{
  const response=await route.fetch(),rows=await response.json(),first=rows[0],extra=structuredClone(first);
  first.delivery_mode='in_person';first.source_code='helpinet';first.name='Binario di esempio';first.place.name='Binario di esempio';first.offers=[{label:'Orientamento al lavoro'}];first.conditions=[{text:'Accesso libero',state:'known'}];first.access_tags=[{label:'Accesso libero'}];
  Object.assign(extra,{id:'00000000-0000-0000-0000-000000000009',name:first.name,service_title:first.name,delivery_mode:'in_person',source_code:'helpinet',place_id:'different-site-id'});
  extra.place={...first.place,id:'different-site-id'};await route.fulfill({response,json:[first,extra]});
 });
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 await page.locator('.place-target').first().click();await expect(page.locator('.place-service-count')).toHaveText('2 servizi');
  await expect(page.locator('.place-service-list').first()).toContainText('Orientamento al lavoro');await expect(page.locator('.place-service-list').first()).not.toContainText('Accesso libero');await expect(page.locator('.place-service-list .service-status')).toHaveCount(2);
 const choices=page.locator('.place-service-list');await expect(choices.locator('.poi-item')).toHaveCount(2);await expect(choices.locator('.service-toolbar')).toHaveCount(0);
 await expect(choices.locator('.poi-item').first()).toHaveCSS('display','flex');await expect(choices.locator('.poi-item .info').first()).toHaveCSS('display','flex');
 await expect(choices.locator('.marker-stripe').first()).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await expect(choices.locator('.related-service-title').first()).toHaveCSS('font-family','Fraunces, serif');
 await expect(choices.locator('.related-service-access')).toHaveCount(0);
 for(const width of [320,675,1024]){
  await page.setViewportSize({width,height:662});
  const header=await page.locator('#sheet-detail .place-heading').evaluate(el=>{
   const title=el.querySelector('h2').getBoundingClientRect(),address=el.querySelector('.place-service-address').getBoundingClientRect(),count=el.querySelector('.place-service-count').getBoundingClientRect(),box=el.getBoundingClientRect();
   return {addressBelowTitle:address.top>=title.bottom,countAfterTitle:count.left>=title.right||count.top>=title.bottom,countInside:count.right<=box.right+1,overflow:el.scrollWidth>el.clientWidth};
  });expect(header).toEqual({addressBelowTitle:true,countAfterTitle:true,countInside:true,overflow:false});
 }
 await page.screenshot({path:info.outputPath('site-chooser-list-rows.png')});
 await choices.locator('[data-service-id="'+SERVICE+'"]').click();await expect(page.locator('#sheet-detail')).toHaveClass(/service-mode/);
 await page.locator('#sheet-detail [data-back-service]').click();await expect(choices).toBeVisible();await expect(page.locator('.place-service-count')).toHaveText('2 servizi');
 await expect(page.locator('.place-fan')).toHaveCount(0);
});

for(const [mode,kind] of [['metro','Metro'],['rail','Treno'],['tram','Tram'],['bus','Bus']]){
 test('transport heading centers mode above stop name '+mode,async({page})=>{
  await page.setViewportSize({width:470,height:662});await page.route('https://**/*',route=>route.abort());
  await localLayersFixture(page);
  const station={type:'Feature',geometry:{type:'Point',coordinates:[12.54,41.92]},properties:{kind:mode==='metro'||mode==='rail'?'station':'stop',transport_type:mode,name:'Fermata di verifica',code:'77460',stop_ids:['test-stop'],routes:[{route_id:'test-route',code:'A',mode}]}};
  await page.route('**/api/preview/transport',route=>route.fulfill({json:{availability:'available',features:[station],service_date:'2026-12-02',refresh:{},manifest:{}}}));
  let releaseDepartures;const departuresReady=new Promise(resolve=>{releaseDepartures=resolve;});
  await page.route('**/api/preview/transit/departures?**',async route=>{await departuresReady;await route.fulfill({json:{availability:'available',departures:[{code:'A',mode,headsign:'Direzione test',times:[{time:'20:10',in_min:4},{time:'20:15',in_min:9},{time:'20:20',in_min:14}]}],alerts:[],now:'20:06'}});});
  await page.goto('/map?vista=2d&lang=it');await page.locator('[data-sheet="layers"]').click();await page.locator('#transport-toggle').click();await page.locator('#sheet-layers [data-close]').click();
  await expect(page.locator('.tl-icon .transport-line-items')).toHaveCount(0);
  await page.locator('.tl-icon').first().click();
  const meta=page.locator('#sheet-transit .transit-heading-meta');await expect(meta.locator('.line-mode')).toHaveText(kind);await expect(meta.locator('.tl-popup-kind')).toHaveCount(0);await expect(page.locator('#transit-title')).toHaveText('Fermata di verifica');
  const code=page.locator('#sheet-transit .sheet-head>.tl-stop-code');await expect(code).toHaveText('77460');await expect(page.locator('#transit-body .tl-stop-code')).toHaveCount(0);
  // Departures replace the header nodes. Read all geometry in one DOM task,
  // requiring the same visible layout before and after the async update.
  const headingGeometry=()=>expect.poll(()=>page.locator('#sheet-transit .sheet-head').evaluate(head=>{
   const code=head.querySelector(':scope>.tl-stop-code'),title=head.querySelector('#transit-title');
   if(!code||!title)return {visible:false,codeBelowTitle:false,codeCentered:false};
   const c=code.getBoundingClientRect(),t=title.getBoundingClientRect();
   return {visible:c.width>0&&c.height>0&&t.width>0&&t.height>0&&window.getComputedStyle(head).visibility==='visible',
    codeBelowTitle:c.y>=t.y+t.height,codeCentered:Math.abs(c.x+c.width/2-t.x-t.width/2)<2};
  })).toEqual({visible:true,codeBelowTitle:true,codeCentered:true});
  await headingGeometry();
  await expect(page.locator('#transit-body .tl-dep')).toContainText('Carico i prossimi passaggi');
  releaseDepartures();await expect(page.locator('#transit-body .tl-departure-list li')).toHaveCount(3);
  await headingGeometry();
  await expect(page.locator('#transit-body .tl-popup-kind,#transit-body .tl-popup-lines')).toHaveCount(0);
  await expect(page.locator('#sheet-transit')).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  await expect.poll(()=>page.locator('#sheet-transit .sheet-head').evaluate(el=>{const meta=el.querySelector('.transit-heading-meta'),title=el.querySelector('#transit-title');return Boolean(meta&&meta.getBoundingClientRect().bottom<=title.getBoundingClientRect().top);})).toBe(true);
  expect(await page.locator('#transit-body').evaluate(el=>window.getComputedStyle(el).textAlign)).toBe('center');
  await expect(page.locator('#sheet-transit .sheet-head')).toHaveCSS('text-align','center');
  await expect(page.locator('#transit-body .tl-departures>li').first()).toHaveCSS('text-align','start');
  await expect(page.locator('#transit-body .tl-direction').first()).toHaveCSS('justify-content',/^(flex-|flow-)?start$/);
  await expect(page.locator('#transit-body .tl-departure-list').first()).toHaveCSS('text-align','start');
  await expect(page.locator('#transit-body .tl-departure-list li')).toHaveCount(3);
  const times=await page.locator('#transit-body .tl-departure-time').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().top));expect(times[0]).toBeLessThan(times[1]);expect(times[1]).toBeLessThan(times[2]);
  await page.locator('#transit-body').hover();await page.mouse.wheel(0,100);await expect(page.locator('#sheet-transit')).toHaveClass(/detail-expanded/);
  await expect(page.locator('.map-side-tools').first()).not.toBeVisible();
 });
}

test('saved-library service back restores its saved origin',async({page})=>{
 await openMap(page);await openSaved(page);
 // Create a saved entry through the existing visible controls.
 await page.locator('#sheet-saved [data-close]').click();await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();await page.locator('#sheet-detail [data-add-to-list]').click();await saveTo(page);await page.locator('#sheet-detail [data-close-service]').click();
 await openSaved(page);await page.locator('#sheet-saved [data-saved-select]').first().click();
 const panel=page.locator('#sheet-detail');await expect(panel).toHaveClass(/shown/);
 await panel.locator('[data-back-service]').click();await expect(panel).not.toHaveClass(/shown/);await expect(page.locator('#sheet-saved')).toHaveClass(/shown/);
});


test('service summary reuses stops and organizer facts, removes redundant advice and exits focus',async({page},info)=>{
 await page.setViewportSize({width:470,height:662});
 let requests=0;
 await localLayersFixture(page);
 const line={route_id:'MA',code:'A',mode:'metro',color:'#ffffff',stop_ids:['test-stop']};
 const stops=[{stop_name:'Termini',modes:['metro','rail'],distance_m:280,walk_min:5,lines:[line,{...line,mode:'rail',code:'REG',route_id:'rail',color:'#b5651d'}],stop_ids:['test-stop']},
 {stop_name:'Repubblica',modes:['metro'],distance_m:350,walk_min:7,lines:[line],stop_ids:['second-stop']},
 {stop_name:'RIPETTA/ARA PACIS',modes:['bus'],distance_m:400,walk_min:8,lines:[{...line,mode:'bus',code:'628'}],stop_ids:['bus-stop']},
 {stop_name:'ROMA TERMINI',modes:['rail'],distance_m:450,walk_min:9,lines:[{...line,mode:'rail',code:'REG',route_id:'rail',color:'#b5651d'}],stop_ids:['rail-stop']}];
 await page.route(/\/api\/public\/services\?/,async route=>{const response=await route.fetch(),rows=await response.json();rows[0].organizers=[{id:'org',name:'Associazione città'}];await route.fulfill({response,json:rows});});
 await page.route('**/api/preview/transit/places/*',route=>{requests++;return route.fulfill({json:{availability:'available',lines:[line],stops,alerts:[]}});});
 await page.route('**/api/preview/transport',route=>route.fulfill({json:{availability:'available',features:[],refresh:{}}}));
 await openMap(page);await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 const sheet=page.locator('#sheet-detail'),summary=sheet.locator('.service-summary');
 await expect(summary.locator('.summary-stop')).toHaveCount(2);await expect(summary).toContainText('Termini');await expect(summary).not.toContainText('Roma Termini');await expect(summary.locator('.line-chip.rail')).toHaveAttribute('title','Treno REG');await expect(summary).not.toContainText('Repubblica');await expect(summary).not.toContainText('Ripetta/Ara Pacis');await expect(summary).not.toContainText('628');await expect(summary).not.toContainText('≈');await expect(summary.locator('[data-walk-distance]')).toHaveCount(0);
 await expect(summary).toContainText('Organizzatore');await expect(summary).toContainText('Associazione città');expect(requests).toBe(1);
 await expect(summary.locator('.line-chip')).toHaveCount(2);await expect(summary.locator('.line-chip.rail .transport-mode-icon')).toHaveCount(1);await expect(summary.locator('.line-chip.metro')).toHaveAttribute('title','Metro A');await expect(summary.locator('.line-chip.bus')).toHaveCount(0);await expect(summary.locator('.line-code')).toHaveCount(2);
 await expect(summary.locator('.line-chip.metro .line-mode')).toHaveCSS('background-color','rgb(196, 22, 28)');await expect(summary.locator('.line-chip.metro .line-mode')).toHaveCSS('color','rgb(255, 255, 255)');
 await expect(sheet).not.toContainText('La pubblicazione locale conserva');await expect(sheet).not.toContainText('Calendario interpretato come completo');
 await expect(sheet.locator('.sheet-nav-row')).toHaveCSS('backdrop-filter','none');
 await expect(sheet.locator('.sheet-nav-row')).toHaveCSS('position','absolute');await expect(sheet.locator('#detail-bar')).toHaveCSS('position','absolute');
 const paper=await sheet.evaluate(el=>window.getComputedStyle(el).backgroundColor);
 await expect(sheet.locator('.sheet-nav-row')).toHaveCSS('background-color',paper);await expect(sheet.locator('#detail-bar')).toHaveCSS('background-color',paper);
 const extent=await sheet.locator('#detail-body').evaluate(el=>({body:el.getBoundingClientRect(),card:el.parentElement.getBoundingClientRect(),nav:document.querySelector('#sheet-detail .sheet-nav-row').getBoundingClientRect()}));expect(Math.abs(extent.body.top-extent.card.top)).toBeLessThan(2);expect(Math.abs(extent.body.bottom-extent.card.bottom)).toBeLessThan(2);
 await sheet.locator('#detail-toggle').press('End');await expect(sheet.locator('#detail-bar')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(sheet.locator('.sheet-nav-row')).toHaveCSS('background-color',paper);await sheet.locator('[data-focus-route="MA"]').first().scrollIntoViewIfNeeded();await sheet.locator('[data-focus-route="MA"]').first().click();
 const exit=page.getByRole('button',{name:'Torna alla mappa',exact:true});await expect(exit).toBeVisible();
 const box=await exit.boundingBox(),header=await page.locator('.map-topbar').boundingBox();expect(box.y).toBeGreaterThanOrEqual(header.y+header.height);
 await page.screenshot({path:info.outputPath('preview-reachable-exit.png')});
 await page.locator('#view-toggle').press('End');await expect(page.locator('#service-drawer')).toHaveAttribute('data-snap','full');
 await expect(exit).toBeVisible();await expect(page.locator('#service-drawer .map-preview-controls')).toHaveCount(1);
 await exit.click();await expect(exit).not.toBeVisible();await expect(page.locator('.tl-focus-chip')).not.toBeVisible();
 await expect(page.locator('.leaflet-container')).toHaveCount(1);
 await page.locator('#drawer-close').click();await page.locator('#view-toggle').click();await page.locator('#poi-list [data-id="'+SERVICE+'"] .poi-item').click();
 await sheet.locator('#detail-toggle').press('End');await sheet.locator('[data-focus-route="MA"]').first().click();await expect(exit).toBeVisible();
 await page.keyboard.press('Escape');await expect(exit).not.toBeVisible();await expect(page.locator('#service-query')).toHaveValue('');
});


test('address panel holds its height until two quiet seconds after shorter results',async({page})=>{
 await page.setViewportSize({width:675,height:662});await catalogueFixture(page);
 await page.route('**/api/address-catalog/v1/suggest',route=>{
  const body=route.request().postDataJSON();return route.fulfill({json:{input_revision:body.input_revision,suggestions:Array.from({length:body.query==='via d'?1:5},(_,i)=>({kind:'street',street_id:String(i),label:'Via di esempio '+i,address:{street:'Via di esempio '+i}}))}});
 });
 await openMap(page);await page.locator('[data-sheet="location"]').click();const input=page.locator('#addr-input'),panel=page.locator('#sheet-location');
 await input.fill('via');await expect(panel.locator('[role="option"]')).toHaveCount(5);await expect(panel).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');const before=await panel.boundingBox();
 await page.clock.install();await input.fill('via d');await expect(page.locator('#address-results')).toHaveJSProperty('inert',true);
 await input.press('End');await input.press('Tab');await expect(input).toHaveValue('via d');await input.press('End');
 expect(Math.abs((await panel.boundingBox()).y-before.y)).toBeLessThan(1);
 await page.clock.runFor(250);await expect(panel.locator('[role="option"]')).toHaveCount(1);
 expect(Math.abs((await panel.boundingBox()).height-before.height)).toBeLessThan(1);
 await page.clock.runFor(2100);await expect.poll(async()=>(await panel.boundingBox()).height).toBeLessThan(before.height-30);
 await expect(page.locator('#pick-reference-location')).toBeInViewport();await expect(page.locator('#clear-reference')).toBeInViewport();
});


for(const [width,language] of [[470,'it'],[320,'ar']]){
 test('busy transport groups disclose complete routes without opening a service '+language,async({page},info)=>{
  await page.setViewportSize({width,height:662});
  await localLayersFixture(page);
  const lines=Array.from({length:12},(_,i)=>({route_id:'bus-'+i,mode:'bus',code:String(100+i),color:'#3d4a5c'}));
  const stop={mode:'bus',stop_name:'Fermata con molte linee',modes:['bus'],stop_ids:['busy'],distance_m:100,walk_min:2,lines};
  let details=0;
  await page.route(/\/api\/public\/services\?/,async route=>{
   const response=await route.fetch(),services=await response.json();
   for(const service of services){service.place_id='busy-place';service.place={...service.place,id:'busy-place'};}
   await route.fulfill({response,json:services});
  });
  await page.route('**/api/preview/transit/places',route=>route.fulfill({json:{availability:'available',places:{'busy-place':{mode_groups:[{...stop,mode:'rail',lines:lines.map(line=>({...line,mode:'rail'}))}]}}}}));
  await page.route('**/api/preview/transit/places/*',route=>{details++;return route.fulfill({json:{availability:'available',lines,stops:[stop],alerts:[]}});});
  await openMap(page,language);
  const row=page.locator('#poi-list .service-list-item').first(),toggle=row.locator('.transport-lines-toggle');
  await expect(toggle).toHaveText('12 linee');await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(row.locator('.transport-line-items')).not.toBeVisible();
  await expect(row.locator('.poi-item button')).toHaveCount(0);expect(details).toBe(0);
  await toggle.press('Enter');await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(row.locator('.transport-line')).toHaveCount(12);await expect(row.locator('.transport-line').last()).toBeVisible();
  await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);expect(details).toBe(0);
  const bounds=await row.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));expect(bounds.scroll).toBeLessThanOrEqual(bounds.width+1);
  await toggle.press('Space');await expect(row.locator('.transport-line-items')).not.toBeVisible();
  await row.locator('.poi-item').click();
  const summary=page.locator('.service-transit-summary');await expect(summary.locator('.line-chip.bus')).toHaveCount(0);await expect(summary.locator('.transport-lines-toggle')).toHaveCount(0);await expect(summary).toBeHidden();
  const access=page.locator('.nearest-stop-lines');await expect(access.locator('.transport-lines-toggle')).toHaveText('12 linee');
  await page.locator('#detail-toggle').press('End');await access.locator('.transport-lines-toggle').click();await expect(access.locator('.transport-line').last()).toBeVisible();
  const badge=access.locator('.transport-line-label').first();await expect(badge).toHaveCSS('background-color','rgb(255, 255, 255)');await expect(badge).toHaveCSS('border-top-color','rgb(61, 74, 92)');
  await expect(access.locator('.transport-group')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await page.screenshot({path:info.outputPath('busy-transport-expanded.png')});
 });
}


test.describe('transport legend and compact identifiers',()=>{
 test.use({hasTouch:true});
 test('native mode filters sit by expanded mode-only badges and readable chips retain touch targets',async({page},info)=>{
  await page.setViewportSize({width:320,height:662});const modes=[];
  await localLayersFixture(page);
  const station={type:'Feature',geometry:{type:'Point',coordinates:[12.54,41.92]},properties:{kind:'stop',transport_type:'bus',name:'Fermata compatta',stop_ids:['test-stop'],routes:[{route_id:'90',code:'90',mode:'bus'}]}};
  await page.route('**/api/preview/transport',route=>{modes.push(route.request().postDataJSON().modes);return route.fulfill({json:{availability:'available',features:[station],refresh:{}}});});
  const accessLine={route_id:'90',mode:'bus',code:'90',stop_ids:['test-stop'],stop_name:'Fermata compatta',distance_m:100,walk_min:2};
  await page.route('**/api/preview/transit/places/*',route=>route.fulfill({json:{availability:'available',lines:[accessLine],stops:[{...accessLine,modes:['bus'],lines:[accessLine]}],alerts:[]}}));
  await page.route('**/api/preview/transit/departures?**',route=>route.fulfill({json:{availability:'available',departures:[]}}));
  await openMap(page);await page.locator('#drawer-close').click();await page.getByRole('button',{name:'Livelli della mappa',exact:true}).click();
  const legend=page.locator('#transport-modes');await expect(legend.locator('.transport-mode-choice')).toHaveCount(4);await expect(legend.locator('.transport-lines-toggle')).toHaveCount(0);await expect(legend.locator('.transport-line-label')).toHaveText(['A','B','B1','C']);
  await expect(legend.locator('svg.transport-mode-icon')).toHaveCount(3);await expect(legend.locator('[data-transport-legend="metro"]')).toHaveText('MetroABB1C');await expect(legend).not.toContainText('REG');await expect(legend).not.toContainText('zoom');await expect(legend).not.toContainText('dettaglio');
  for(const [mode,name] of [['metro','Metro'],['rail','Treni'],['tram','Tram'],['bus','Autobus']]){
   const input=legend.locator('#transport-'+mode);await expect(input).toHaveAccessibleName(name);await expect(input.locator('..').locator('[data-transport-legend="'+mode+'"]')).toHaveCount(1);
  }
  await legend.locator('[data-transport-legend="bus"]').click();await expect(legend.locator('#transport-bus')).toBeChecked();await expect.poll(()=>modes.at(-1)).toBe('bus');
  await page.screenshot({path:info.outputPath('mode-only-legend.png')});await page.locator('#sheet-layers [data-close]').click();await page.locator('.tl-icon').first().click();await expect(page.locator('#transit-title')).toHaveText('Fermata compatta');
  const heading=page.locator('#sheet-transit .tl-popup-lines'),label=heading.locator('.transport-line-label');await expect(label).toHaveText('90');
  await expect.poll(()=>label.evaluate(el=>parseFloat(window.getComputedStyle(el).fontSize)/parseFloat(window.getComputedStyle(el.closest('.transport-group')).fontSize))).toBeCloseTo(1,2);
  await expect.poll(()=>label.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(26);await expect(heading.locator('.transport-line-items')).toHaveCSS('gap','2px');
  await page.locator('#sheet-transit [data-close]').click();await page.locator('#view-toggle').click();await page.locator('#poi-list .poi-item').first().click();
  await page.locator('#detail-toggle').press('End');const target=page.locator('.nearest-stop-lines button.transport-line').first();await target.scrollIntoViewIfNeeded();
  const hit=await target.boundingBox(),visual=await target.locator('.transport-line-label').boundingBox();expect(hit.width).toBeGreaterThanOrEqual(44);expect(hit.height).toBeGreaterThanOrEqual(44);expect(visual.height).toBeGreaterThanOrEqual(26);
 });
});


test('live arrivals have inline dots and scheduled arrivals keep equal readable size',async({page})=>{
 await page.setViewportSize({width:675,height:662});
 await localLayersFixture(page);
 const station={type:'Feature',geometry:{type:'Point',coordinates:[12.54,41.92]},properties:{kind:'stop',transport_type:'tram',name:'Fermata live',code:'77460',stop_ids:['live-stop'],routes:[{route_id:'3',code:'3',mode:'tram'}]}};
 await page.route('**/api/preview/transport',route=>route.fulfill({json:{availability:'available',features:[station],refresh:{}}}));
 await page.route('**/api/preview/transit/departures?**',route=>route.fulfill({json:{availability:'available',now:'00:14',realtime:{status:'live'},alerts:[],departures:[{route_id:'3',code:'3',mode:'tram',headsign:'VALLE GIULIA',realtime:[{time:'00:48',in_min:34,delay_min:14},{time:'00:58',in_min:44,delay_min:10}],times:[{time:'00:14',in_min:0},{time:'00:34',in_min:20},{time:'00:54',in_min:40}]}]}}));
 await openMap(page);await page.locator('#drawer-close').click();await page.getByRole('button',{name:'Livelli della mappa',exact:true}).click();await page.locator('#transport-toggle').click();await page.locator('#sheet-layers [data-close]').click();await page.locator('.tl-icon').first().click();
 const body=page.locator('#transit-body'),live=body.locator('.tl-dep-times.live'),scheduled=body.locator('.tl-dep-scheduled');
 await expect(live.locator('.tl-departure-time')).toHaveCount(2);await expect(live.locator('.tl-departure-time>.tl-live-dot')).toHaveCount(2);await expect(live.locator(':scope>.tl-live-dot')).toHaveCount(0);
 await expect(scheduled.locator('.tl-departure-time')).toHaveCount(3);await expect(scheduled.locator('.tl-live-dot')).toHaveCount(0);await expect(scheduled).not.toContainText('Orari programmati');
 await expect(live).toHaveCSS('font-size','16px');await expect(scheduled).toHaveCSS('font-size','16px');await expect(live).toContainText('00:48 (tra 34 min · +14′)');await expect(scheduled).toContainText('00:14 (in partenza)');
 const adjacent=await live.locator('.tl-departure-time').evaluateAll(rows=>rows.every(row=>{const dot=row.querySelector('.tl-live-dot').getBoundingClientRect(),value=row.querySelector('span:last-child').getBoundingClientRect();return Math.abs(dot.y+dot.height/2-value.y-value.height/2)<2&&dot.right<value.left;}));expect(adjacent).toBe(true);
});


test('short transport cards ignore scroll expansion until disclosure content needs space',async({page})=>{
 await page.setViewportSize({width:675,height:662});
 await localLayersFixture(page);
 const station={type:'Feature',geometry:{type:'Point',coordinates:[12.54,41.92]},properties:{kind:'stop',transport_type:'bus',name:'STAZIONE S. PIETRO (FL)',code:'30836',stop_ids:['short-stop'],routes:[{route_id:'62',mode:'bus',code:'62'}]}};
 await page.route('**/api/preview/transport',route=>route.fulfill({json:{availability:'available',features:[station],refresh:{}}}));
 await page.route('**/api/preview/transit/departures?**',route=>route.fulfill({json:{availability:'available',departures:[],alerts:[{header:'Avviso di verifica',description:Array(60).fill('Dettaglio utile della deviazione.').join('\n')}],now:'00:14'}}));
 await openMap(page);await page.locator('#drawer-close').click();await page.getByRole('button',{name:'Livelli della mappa',exact:true}).click();await page.locator('#transport-toggle').click();await page.locator('#sheet-layers [data-close]').click();await page.locator('.tl-icon').first().click();
 const sheet=page.locator('#sheet-transit'),body=page.locator('#transit-body'),handle=page.locator('#transit-toggle');await expect(body).not.toContainText('Nessuna corsa programmata qui.');
 await expect.poll(()=>body.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
 await body.hover();await page.mouse.wheel(0,100);await expect(sheet).not.toHaveClass(/detail-expanded/);await expect(handle).toHaveAttribute('aria-expanded','false');
 await handle.press('End');await expect(sheet).toHaveClass(/detail-expanded/);await handle.press('Home');await expect(sheet).not.toHaveClass(/detail-expanded/);
 await body.locator('.tl-alerts summary').click();await expect.poll(()=>body.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeGreaterThan(1);
 await body.hover();await page.mouse.wheel(0,100);await expect(sheet).toHaveClass(/detail-expanded/);
});

for(const [width,language] of [[320,'ar'],[675,'it'],[1024,'en']]){
 test('compact service metadata hides missing fields and surface transport '+width,async({page},info)=>{
  await page.setViewportSize({width,height:662});
  await localLayersFixture(page);
  await page.route(/\/api\/public\/services\?/,async route=>{
   const response=await route.fetch(),rows=await response.json();
   rows[0].place_id='compact-place';rows[0].place.id='compact-place';
   await route.fulfill({response,json:rows});
  });
  const lines=[{mode:'metro',code:'A',route_id:'MA'},{mode:'bus',code:'590',route_id:'590'},{mode:'rail',code:'FL1',route_id:'FL1'}];
  const stops=lines.map((line,i)=>({mode:line.mode,modes:[line.mode],stop_name:['Porta Furba','Tuscolana','Roma Test'][i],lines:[line],distance_m:200,walk_min:4,stop_ids:[String(i)]}));
  await page.route('**/api/preview/transit/places',route=>route.fulfill({json:{availability:'available',places:{'compact-place':{mode_groups:stops}}}}));
  await page.route('**/api/preview/transit/places/*',route=>route.fulfill({json:{availability:'available',stops,lines,alerts:[]}}));
  await openMap(page,language);await page.locator('#view-toggle').press('End');const row=page.locator('#poi-list .service-list-item').first(),metadata=row.locator('.transit-badge');await row.scrollIntoViewIfNeeded();
  await expect(metadata.locator('.summary-stop')).toHaveCount(2);await expect(metadata.locator('.service-summary-label')).toHaveCount(0);await expect(metadata.locator('.summary-stop>strong')).toHaveCount(2);await expect(metadata.locator('.transport-mode')).toHaveText(['M','']);await expect(metadata).not.toContainText('Tuscolana');await expect(metadata.locator('[data-walk-distance]')).toHaveCount(0);
  await expect(row.locator('.service-status')).toBeHidden();await expect(row.locator('.poi-item')).toHaveCSS('text-align','start');
  const bounds=await row.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));expect(bounds.scroll).toBeLessThanOrEqual(bounds.width+1);
  const address=await row.locator('.facility-name').boundingBox(),transport=await metadata.boundingBox();expect(transport.y).toBeGreaterThanOrEqual(address.y+address.height);expect(Math.abs(language==='ar'?transport.x+transport.width-address.x-address.width:transport.x-address.x)).toBeLessThan(2);
  await expect(row.locator('.service-today,.list-who,[data-share-service]')).toHaveCount(0);await expect(row.locator('.service-toolbar-compact')).toHaveCount(0);
  const stripe=await row.locator(':scope>.marker-stripe').boundingBox(),card=await row.boundingBox();expect(Math.abs(stripe.y-card.y-12)).toBeLessThan(1);expect(stripe.y+stripe.height).toBeGreaterThanOrEqual(transport.y+transport.height-1);expect(Math.abs(card.y+card.height-stripe.y-stripe.height-13)).toBeLessThan(1);await expect(row.locator('.poi-item .marker-stripe')).toHaveCount(0);
  await page.screenshot({path:info.outputPath('compact-results-'+width+'.png')});
  await row.locator('.poi-item').click();const sheet=page.locator('#sheet-detail');
  await expect(sheet.locator('[data-opening-cell]')).toBeHidden();await expect(sheet.locator('#sec-orari')).toHaveCount(0);await expect(sheet.locator('[data-jump="orari"]')).toBeHidden();
  await expect(sheet.locator('.service-transit-summary')).toBeVisible();await expect(sheet.locator('.summary-stop')).toHaveCount(2);
  await expect(sheet.locator('#sec-arrivare .line-chip.bus')).toHaveCount(1);
 });
}

for(const [width,language] of [[320,'ar'],[675,'it'],[1024,'en']]){
 test('compact category strip shares multi-selection and Explore reset '+language,async({page},info)=>{
  await page.setViewportSize({width,height:662});
  const choices=[['orientamento','Orientamento','#466b70'],['salute','Salute','#b51947'],['mangiare','Mangiare','#dc6907'],['dormire','Dormire','#245987'],['istruzione','Istruzione','#317980'],['documenti','Documenti e diritti','#503b94'],['vestiti','Vestiti e coperte','#347d92']];
  await page.route(/\/api\/public\/services\?/,async route=>{
   const response=await route.fetch(),rows=await response.json(),first=rows[0];
   await route.fulfill({response,json:choices.map(([slug,label,color],i)=>({...structuredClone(first),id:'00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'),service_title:'Servizio '+i,needs:[slug],offers:[],category:{...first.category,id:i+1,slug,label,color}}))});
  });
  await openMap(page,language);await page.locator('#view-toggle').press('End');
  const bar=page.locator('#list-categories'),explore=bar.locator('#explore-categories'),tags=bar.locator('[data-need]');
  await expect(explore).toHaveAttribute('aria-pressed','true');await expect(tags).toHaveCount(7);await expect(page.locator('#list-count')).toHaveText('7');
  await expect(page.locator('#list-title')).toHaveClass(/sr-only/);await expect(page.locator('.list-header .list-toolbar,.list-header .list-filter-btn,.list-header #reference-status')).toHaveCount(0);
  expect((await page.locator('.list-header').boundingBox()).height).toBeLessThan(110);
  expect(await bar.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
  const selected=bar.locator('[data-need="salute"]');await selected.press('Enter');await expect(selected).toBeFocused();await expect(selected).toHaveAttribute('aria-pressed','true');await expect(explore).toHaveAttribute('aria-pressed','false');await expect(page.locator('#list-count')).toHaveText('1');
  const excluded=bar.locator('[data-need="dormire"]');await expect(excluded).toHaveCSS('background-color','rgb(255, 255, 255)');await expect(excluded).toHaveCSS('color','rgb(36, 89, 135)');await expect(excluded).toHaveCSS('border-top-color','rgb(36, 89, 135)');
  await expect(selected).toHaveCSS('background-color','rgb(181, 25, 71)');await expect(selected).toHaveCSS('color','rgb(255, 255, 255)');
  expect(await excluded.locator('.category-badge').evaluate(el=>window.getComputedStyle(el,'::before').backgroundColor)).toBe('rgb(36, 89, 135)');
  await bar.locator('[data-need="mangiare"]').press('Space');await expect(page.locator('#list-count')).toHaveText('2');
  await expect(page.locator('#cat-grid [data-need="salute"]')).toHaveAttribute('aria-pressed','true');await expect(page.locator('#cat-grid [data-need="mangiare"]')).toHaveAttribute('aria-pressed','true');
  await tags.last().press('Enter');await expect(page.locator('#list-count')).toHaveText('3');expect(Math.abs(await bar.evaluate(el=>el.scrollLeft))).toBeGreaterThan(0);
  const bounds=await page.locator('.list-header').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));expect(bounds.scroll).toBeLessThanOrEqual(bounds.width+1);
  await explore.press('Enter');await expect(explore).toBeFocused();await expect(explore).toHaveAttribute('aria-pressed','true');await expect(page.locator('#list-count')).toHaveText('7');
  await expect.poll(async()=>{const count=await page.locator('#list-count').boundingBox(),search=await page.locator('.drawer-search-row').boundingBox();return count.y-search.y-search.height;}).toBeGreaterThanOrEqual(0);
  await page.screenshot({path:info.outputPath('category-strip-'+language+'.png')});
  await page.locator('#view-toggle').press('Home');await page.locator('.map-side-left [data-sheet="filters"]').click();
  await expect(page.locator('#sort-services')).toBeVisible();await expect(page.locator('#pick-reference')).toBeVisible();
  await page.locator('#cat-grid [data-need="salute"]').click();await page.locator('#filters-search').click();
  await expect(selected).toHaveAttribute('aria-pressed','true');await expect(explore).toHaveAttribute('aria-pressed','false');await expect(page.locator('#list-count')).toHaveText('1');
  await page.locator('#service-query').fill('nessun-risultato');await expect(page.locator('#list-count')).toHaveText('0');
  await explore.press('Enter');await expect(explore).toHaveAttribute('aria-pressed','true');await expect(page.locator('#service-query')).toHaveValue('nessun-risultato');await expect(page.locator('#list-count')).toHaveText('0');
  await page.locator('#service-query-clear').click();await expect(page.locator('#list-count')).toHaveText('7');
 });
}

test('result and place rows omit actions while the internal service card retains its toolbar',async({page},info)=>{
 await openMap(page);await page.locator('#view-toggle').press('End');const row=page.locator('#poi-list .service-list-item').first();
 await expect(row.locator('.service-toolbar')).toHaveCount(0);await row.locator('.poi-item').press('Enter');
 const bar=page.locator('#detail-bar .service-toolbar');await expect(bar).toBeVisible();await expect(bar.locator(':scope>button')).toHaveCount(4);
 await bar.locator('[data-service-options]').press('Enter');await expect(page.locator('.service-options-dialog[open]')).toBeVisible();await page.keyboard.press('Escape');await expect(bar.locator('[data-service-options]')).toBeFocused();
 await page.screenshot({path:info.outputPath('detail-actions-retained.png')});
});

test('retained named-list copies resolve row options and quick favorites refresh the visible library',async({page})=>{
 await openMap(page);await page.route('**/api/public/services/'+SERVICE+'?**',async route=>{const response=await route.fetch(),card=await response.json();card.contacts=[{type:'phone',value:'06999999'}];await route.fulfill({response,json:card});});const collection=await seedCollection(page);
 const retained=await page.evaluate(async collection=>{
  const {createCollections}=await import('/static/js/features/favorites/collections.js');const cards=createCollections({territory:'roma'}).cards(collection);return (await cards.list())[0].id;
 },collection);
 await openSaved(page);const group=page.locator('[data-saved-group="'+collection+'"]'),row=group.locator('.service-list-item');await expect(row).toHaveCount(1);
 await row.locator('[data-service-options]').click();await expect(page.locator('.service-options-dialog .service-more-options .phone')).toHaveAttribute('href','tel:06999999');await page.keyboard.press('Escape');
 await row.locator('[data-favorite-quick]').press('Enter');await expect(row.locator('[data-favorite-quick]')).toHaveAttribute('aria-pressed','true');await expect(page.locator('[data-saved-group="favorites"] .service-list-item')).toHaveCount(1);await expect(row.locator('[data-favorite-quick]')).toBeFocused();
 await page.locator('[data-saved-group="favorites"] [data-favorite-quick]').press('Enter');await expect(page.locator('[data-saved-group="favorites"] .service-list-item')).toHaveCount(0);await expect(group.locator('.service-list-item')).toHaveCount(1);await expect(row.locator('[data-favorite-quick]')).toHaveAttribute('aria-pressed','false');await expect(row.locator('[data-favorite-quick]')).toBeFocused();
 expect(await row.locator('[data-favorite-id]').getAttribute('data-favorite-id')).toBe(retained);await expect(page.locator('#sheet-saved')).toHaveClass(/shown/);
});


for(const [width,language] of [[320,'ar'],[675,'it'],[1024,'en']]){
 test('single-category subcategories share counts and form contained vertical rows '+language,async({page},info)=>{
  await page.setViewportSize({width,height:662});
  const offers=[{code:'mensa',need:'mangiare',label:'Pasto sul posto (mensa)'},{code:'asporto',need:'mangiare',label:'Pasto da asporto o in strada'},{code:'viveri',need:'mangiare',label:'Cibo da cucinare: viveri, pacchi, spesa'}];
  await page.route('**/api/public/taxonomy',route=>route.fulfill({json:{needs:[],offers,meal_times:[],course_levels:[]}}));
  await page.route(/\/api\/public\/services\?/,async route=>{
   const response=await route.fetch(),first=(await response.json())[0];
   const values=[['mensa'],['asporto'],['mensa','asporto'],['viveri'],[],[]];
   await route.fulfill({response,json:values.map((codes,i)=>({...structuredClone(first),id:'00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'),service_title:'Servizio '+i,needs:[i===5?'dormire':'mangiare'],offers:offers.filter(o=>codes.includes(o.code)),category:{...first.category,id:i===5?102:101,slug:i===5?'dormire':'mangiare',label:i===5?'Dormire':'Mangiare',color:i===5?'#2d5f3f':'#d4691a'}}))});
  });
  await openMap(page,language);await page.locator('#view-toggle').press('End');const bar=page.locator('#list-offers');await expect(bar).not.toBeVisible();
  await page.locator('#list-categories [data-need="mangiare"]').press('Enter');await expect(page.locator('#list-count')).toHaveText('5');await expect(bar).toBeVisible();
  const all=bar.locator('[data-browse-offer=""]'),mensa=bar.locator('[data-browse-offer="mensa"]');await expect(all).toHaveAttribute('aria-pressed','true');await expect(all.locator('.offer-count')).toHaveText('5');await expect(all).toHaveCSS('text-decoration-line','none');await expect(mensa).toHaveCSS('text-decoration-line','none');
  await mensa.press('Enter');await expect(mensa).toBeFocused();await expect(mensa).toHaveAttribute('aria-pressed','true');await expect(page.locator('#list-count')).toHaveText('3');
  await bar.locator('[data-browse-offer="asporto"]').press('Space');await expect(page.locator('#list-count')).toHaveText('4');
  await expect(page.locator('#offer-groups [data-offer="viveri"]')).toHaveAttribute('aria-pressed','false');
  const box=await bar.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);expect(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  const rows=await bar.locator('.offer-chip').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {top:box.top,bottom:box.bottom};}));for(let i=1;i<rows.length;i++)expect(rows[i].top).toBeGreaterThanOrEqual(rows[i-1].bottom);
  await page.locator('#list-categories [data-need="dormire"]').press('Enter');await expect(bar).not.toBeVisible();await page.locator('#list-categories [data-need="dormire"]').press('Enter');await expect(mensa).toHaveAttribute('aria-pressed','true');
  await all.press('Enter');await expect(page.locator('#list-count')).toHaveText('5');await expect(all).toBeFocused();
  await page.locator('#view-toggle').press('Home');await page.locator('.map-side-left [data-sheet="filters"]').click();await page.locator('#offer-groups [data-offer="viveri"]').click();await page.locator('#filters-search').click();await page.locator('#view-toggle').press('End');
  await expect(bar.locator('[data-browse-offer="viveri"]')).toHaveAttribute('aria-pressed','false');await expect(mensa).toHaveAttribute('aria-pressed','true');await expect(page.locator('#list-count')).toHaveText('4');
  await page.screenshot({path:info.outputPath('subcategory-strip-'+language+'.png')});await page.locator('#explore-categories').press('Enter');await expect(bar).not.toBeVisible();await expect(page.locator('#list-count')).toHaveText('6');
 });
}

test('multi-service place icon and total stay stable with one filtered category',async({page})=>{
 await page.route(/\/api\/public\/services\?/,async route=>{const response=await route.fetch(),first=(await response.json())[0];await route.fulfill({response,json:['mangiare','dormire'].map((slug,i)=>({...structuredClone(first),id:'00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'),needs:[slug],category:{...first.category,id:i+101,slug,label:slug,color:i?'#2d5f3f':'#d4691a'}}))});});
 await openMap(page);const pin=page.locator('.place-dot.multi');await expect(pin).toHaveCount(1);await expect(pin.locator('.site-total')).toHaveText('2');await expect(pin.locator('img')).toHaveAttribute('src','/static/assets/icons/ui/multiple-services.svg');
 const before=await pin.evaluate(el=>window.getComputedStyle(el).backgroundImage);expect(before).toContain('linear-gradient');expect(before).not.toContain('conic-gradient');expect(await pin.evaluate(el=>window.getComputedStyle(el,'::before').backgroundImage)).toContain('linear-gradient');await expect(pin).not.toHaveCSS('box-shadow','none');
 await page.locator('#list-categories [data-need="mangiare"]').click();await expect(page.locator('#list-count')).toHaveText('1');await expect(pin).toHaveCount(1);await expect(pin.locator('.site-total')).toHaveText('2');expect(await pin.evaluate(el=>window.getComputedStyle(el).backgroundImage)).toBe(before);
 await page.locator('#view-toggle').press('Home');await page.locator('.place-target').click();await expect(page.locator('#detail-content .place-service-list .service-list-item')).toHaveCount(2);
});

test('internal card options retain modal keyboard return on narrow RTL',async({page},info)=>{
 await page.setViewportSize({width:320,height:662});await openMap(page,'ar');await page.locator('#view-toggle').press('End');const row=page.locator('#poi-list .service-list-item').first();
 await expect(row.locator('.service-toolbar')).toHaveCount(0);await row.locator('.poi-item').press('Enter');
 const options=page.locator('#detail-bar [data-service-options]');await options.press('Enter');const dialog=page.locator('.service-options-dialog[open]');await expect(dialog).toBeVisible();await expect(dialog.locator('#service-options-name')).not.toBeEmpty();await expect(dialog.locator('[data-options-close]')).toBeFocused();
 const modal=await dialog.boundingBox();expect(modal.x).toBeGreaterThanOrEqual(0);expect(modal.x+modal.width).toBeLessThanOrEqual(320);await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.activeElement.closest('dialog')?.classList.contains('service-options-dialog'))).toBe(true);
 await page.screenshot({path:info.outputPath('options-dialog-ar.png')});await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(options).toBeFocused();
});

test('shared-address place uses address heading, adjacent count and one transport summary',async({page},info)=>{
 await page.setViewportSize({width:675,height:662});
 await localLayersFixture(page);
 const address='V.le Giuseppe Mazzini, 73, 00195 Roma RM, Italia';
 await page.route(/\/api\/public\/services\?/,async route=>{
  const response=await route.fetch(),first=(await response.json())[0];
  const rows=Array.from({length:4},(_,i)=>({...structuredClone(first),id:'00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'),place_id:'mazzini-'+i,name:i<2?'CAV Mazzini':'Telefono Rosa',service_title:i<2?'CAV Mazzini':'Telefono Rosa',delivery_mode:'in_person',place:{...first.place,id:'mazzini-'+i,address,name:null},canonical_opening:{status:i===1?'open':'closed'},hours_display:{...first.hours_display,canonical_opening:{status:i===1?'open':'closed'}}}));
  await route.fulfill({response,json:rows});
 });
 const rail={mode:'rail',stop_name:'FLAMINIO',lines:[{mode:'rail',code:'Roma Viterbo (Extraurbana)',route_id:'one'},{mode:'rail',code:'Roma Viterbo (Urbana)',route_id:'two'}]};
 await page.route('**/api/preview/transit/places',route=>route.fulfill({json:{availability:'available',places:{'mazzini-0':{mode_groups:[rail]}}}}));
 await page.route('**/api/preview/transit/places/*',route=>route.fulfill({json:{availability:'available',stops:[{...rail,modes:['rail']}],lines:[],alerts:[]}}));
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?vista=2d&lang=it');
 await expect(page.locator('.place-target')).toHaveCount(1);const pin=page.locator('.place-dot');await expect(pin.locator('.site-total')).toHaveText('4');await expect(pin).toHaveClass(/single/);await expect(pin.locator('img')).not.toHaveAttribute('src',/multiple-services/);
 await page.locator('.place-target').press('Enter');await expect(page.locator('.place-heading h2')).toHaveText(address);await expect(page.locator('.place-service-address')).toHaveCount(0);await expect(page.locator('.place-service-count')).toHaveText('4 servizi');
 await expect(page.locator('.place-transit-summary .summary-stop')).toHaveCount(1);await expect(page.locator('.place-service-list .transit-badge')).toHaveCount(0);await expect(page.locator('.place-service-list .poi-item')).toHaveCount(4);
 const count=await page.locator('.place-service-count').boundingBox(),title=await page.locator('.place-heading h2').boundingBox();expect(count.x-title.x-title.width).toBeLessThan(14);
 await page.screenshot({path:info.outputPath('shared-address-mazzini.png')});
 await page.locator('.place-service-list .poi-item').first().press('Enter');await expect(page.locator('.service-title')).toHaveText('CAV Mazzini');
 const group=page.locator('.service-transit-summary .transport-group');await expect(group).toBeVisible();await expect(group).toHaveCSS('justify-content','center');await expect(group.locator('.transport-line-items')).toHaveCSS('justify-content','center');
 const closed=page.locator('[data-opening-summary] strong');expect(await closed.evaluate(el=>window.getComputedStyle(el,'::before').display)).not.toBe('none');expect(await closed.evaluate(el=>window.getComputedStyle(el,'::before').backgroundColor)).toBe('rgb(181, 52, 44)');
 await page.locator('#sheet-detail [data-back-service]').press('Enter');await page.locator('.place-service-list .poi-item').nth(1).press('Enter');
 const open=page.locator('[data-opening-summary].open strong');await expect(open).toBeVisible();await expect(open).toHaveCSS('color','rgb(8, 122, 50)');expect(await open.evaluate(el=>window.getComputedStyle(el,'::before').backgroundColor)).toBe('rgb(22, 163, 74)');
});

test('results expand on vertical wheel and swipe while horizontal categories stay at half height',async({page})=>{
 await page.route(/\/api\/public\/services\?/,async route=>{const response=await route.fetch(),first=(await response.json())[0];await route.fulfill({response,json:Array.from({length:10},(_,i)=>({...structuredClone(first),id:'row-'+i,service_title:'Servizio '+i}))});});
 await page.setViewportSize({width:675,height:662});await openMap(page);await page.locator('#view-toggle').press('Home');await page.locator('#view-toggle').press('ArrowUp');
 const drawer=page.locator('#service-drawer'),list=page.locator('#list-view');await expect(drawer).toHaveAttribute('data-snap','half');
 await page.locator('#list-categories').hover();await page.mouse.wheel(250,0);await expect(drawer).toHaveAttribute('data-snap','half');
 await list.hover();await page.mouse.wheel(0,200);await expect(drawer).toHaveAttribute('data-snap','full');
 await page.locator('#view-toggle').press('ArrowDown');await expect(drawer).toHaveAttribute('data-snap','half');
 await list.dispatchEvent('touchstart',{touches:[{identifier:1,target:await list.elementHandle(),clientX:100,clientY:500}]});await list.dispatchEvent('touchmove',{touches:[{identifier:1,target:await list.elementHandle(),clientX:100,clientY:420}]});await expect(drawer).toHaveAttribute('data-snap','full');
 await page.locator('#service-query').fill('nessun-risultato-inesistente');await page.locator('#view-toggle').press('ArrowDown');await expect(page.locator('#list-count')).toHaveText('0');
 await list.hover();await page.mouse.wheel(0,200);await expect(drawer).toHaveAttribute('data-snap','half');
});


for(const width of [320,981]){
test('active filters expose translucent map reset but none in full results '+width,async({page})=>{
 await page.setViewportSize({width,height:662});await openMap(page,width===320?'ar':'it');
 await expect(page.locator('[data-reset-browse]:visible')).toHaveCount(0);
 await page.locator('#service-query').fill('nessun-risultato');await expect(page.locator('#list-count')).toHaveText('0');
 const floating=page.locator('.drawer-reset-slot [data-reset-browse]');await expect(floating).toBeVisible();
 await expect.poll(async()=>{const button=await floating.boundingBox(),drawer=await page.locator('#service-drawer').boundingBox();return button.y+button.height-drawer.y;}).toBeLessThanOrEqual(0);
 const button=await floating.boundingBox(),drawer=await page.locator('#service-drawer').boundingBox();expect(Math.abs(button.x+button.width/2-drawer.x-drawer.width/2)).toBeLessThan(2);
 const alpha=await floating.evaluate(el=>Number(window.getComputedStyle(el).backgroundColor.split(',').pop().replace(')','')));expect(alpha).toBeGreaterThan(0);expect(alpha).toBeLessThan(1);await expect(floating).toHaveCSS('opacity','1');
 await page.locator('#view-toggle').press('End');await expect(page.locator('[data-reset-browse]:visible')).toHaveCount(0);await expect(page.locator('.drawer-reset-inline')).toHaveCount(0);
 await page.locator('#view-toggle').press('ArrowDown');await expect(floating).toBeVisible();await floating.press('Enter');await expect(page.locator('#service-query')).toHaveValue('');await expect(page.locator('#list-count')).toHaveText('1');await expect(page.locator('[data-reset-browse]:visible')).toHaveCount(0);await expect(page.locator('#view-toggle')).toBeFocused();
});

}

for(const width of [1440,320]){
 test('credits menu uses the same software identity as the map masthead at '+width,async({page},testInfo)=>{
  await page.setViewportSize({width,height:900});await openMap(page);
  const masthead=(await page.locator('.map-brand-caption small').textContent()).trim();
  await page.locator('[data-sheet="settings"]').click();
  const credits=page.locator('#sheet-settings .app-meta-block .v');
  await expect(credits).toBeVisible();
  expect((await credits.textContent()).trim().startsWith(masthead+' — ')).toBe(true);
  await expect(credits).not.toContainText('v0.2 preview');
  await credits.scrollIntoViewIfNeeded();await expect(credits).toBeInViewport();
  const box=await credits.boundingBox();expect(box.x+box.width).toBeLessThanOrEqual(width);
  await page.screenshot({path:testInfo.outputPath('credits-'+width+'.png')});
 });
}
