/** Visible app journeys, controlled navigation faults and unchanged synthetic snapshots. */
import {test,expect} from '@playwright/test';
import {openMap,openSaved,saveTo,SERVICE} from './helpers.js';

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
  await expect(page.locator('#poi-list [data-favorite-id]')).toHaveCount(2);
  const listBookmark=page.locator('#poi-list [data-favorite-id]').first();
  await listBookmark.click();await saveTo(page);
  await expect(listBookmark).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);
  await page.locator('#poi-list .poi-item').first().click();
  await expect(page.locator('#sheet-detail')).toHaveClass(/shown/);
  await page.locator('#sheet-detail [data-favorite-id]').click();await saveTo(page,'new','Operatori');
  await page.locator('#sheet-detail .service-close').click();
  await openSaved(page);
  await expect(page.locator('#saved-groups .service-list-item')).toHaveCount(2);
  await expect(page.locator('#saved-groups')).toContainText('Via Esempio');
  await expect(page.locator('#saved-groups')).toContainText('Associazione Alfa');
  await page.locator('[data-saved-group="favorites"] [data-favorite-id]').click();
  await page.locator('dialog[open] [data-remove]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#saved-groups .service-list-item')).toHaveCount(1);
  await page.locator('[data-saved-map]:not([disabled])').click();
  await expect(page.locator('#saved-map-name')).toHaveText('Operatori');
  await expect(page.locator('#saved-map-back')).toBeVisible();await page.locator('#saved-map-back').click();
  await expect(page.locator('#sheet-saved')).toHaveClass(/shown/);
  await page.locator('[data-saved-map]:not([disabled])').click();
  await page.locator('#view-toggle').click();
  const secondary=page.locator('#poi-list [data-favorite-id="'+unsaved+'"]');
  await expect(page.locator('#poi-list [data-favorite-id]')).toHaveCount(1);
  await expect(secondary).toHaveCount(0);
  await page.locator('#favorites-show-all').click();
  await expect(page.locator('#saved-map-nav')).not.toBeVisible();
  await expect(page.locator('#poi-list [data-favorite-id]')).toHaveCount(2);
  await expect(secondary).toBeVisible();
  // An equivalent retained-filter result must fail this exact restoration assertion.
  await secondary.evaluate(button=>{button.closest('.service-list-item').style.display='none';});
  let rejected=false;try{await expect(secondary).toBeVisible({timeout:250});}catch{rejected=true;}
  expect(rejected).toBe(true);
  await secondary.evaluate(button=>{button.closest('.service-list-item').style.removeProperty('display');});
  await expect(secondary).toBeVisible();
});

test('storage denial keeps navigation usable without a false saved state',async({page})=>{
  await page.addInitScript(()=>{Object.defineProperty(indexedDB,'open',{value:()=>{throw new DOMException('Denied','SecurityError');}});});
  await openMap(page);await expect(page.locator('#poi-list [data-favorite-id]')).toBeDisabled();
  await openSaved(page);await expect(page.locator('#saved-status')).not.toBeEmpty();
  await page.locator('#sheet-saved [data-close]').click();
  await expect(page.locator('#view-toggle')).toBeVisible();
});

test('network failure reports failed save and leaves the dialog dismissible',async({page})=>{
  await openMap(page);
  await page.route('**/api/public/services/'+SERVICE+'?**',route=>route.abort());
  await page.locator('#poi-list [data-favorite-id]').click();
  const dialog=page.locator('dialog[open]');await dialog.locator('[type="submit"]').click();
  await expect(dialog.locator('[role="status"]')).not.toBeEmpty();
  await expect(page.locator('#poi-list [data-favorite-id]')).toHaveAttribute('aria-pressed','false');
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

test('authenticated Community views retain organizations, roles and selective submitted content',async({page,context},info)=>{
  await context.addCookies([{name:'egi_fixture',value:'moderator',url:'http://127.0.0.1:4341'}]);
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

test('place dot expands before opening the sheet and retains a 44px keyboard target',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?lang=it&vista=2d');
 const dot=page.locator('.place-target').first();await expect(dot).toBeVisible();
 const bounds=await dot.boundingBox();expect(bounds.width).toBeGreaterThanOrEqual(44);expect(bounds.height).toBeGreaterThanOrEqual(44);
 await dot.click();await expect(dot).toHaveAttribute('aria-expanded','true');
 await expect(page.locator('.place-card:visible')).toHaveCount(1);
 await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);
 await page.locator('.place-card:visible').click();await expect(page.locator('#sheet-detail')).toHaveClass(/shown/);
 await page.locator('#sheet-detail .service-close').click();
 await dot.focus();await expect(dot).toHaveAttribute('aria-expanded','true');
 await page.keyboard.press('Escape');await expect(dot).toHaveAttribute('aria-expanded','false');await expect(dot).toBeFocused();
 await page.keyboard.press('Enter');await expect(dot).toHaveAttribute('aria-expanded','true');
 await page.keyboard.press('Tab');await expect(page.locator('.place-card:visible')).toBeFocused();
});

test('place dot accessible text and card preserve Arabic and RTL',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?lang=ar&vista=2d');
 const dot=page.locator('.place-target').first();await expect(dot).toBeVisible();await dot.click();
 const card=page.locator('.place-card:visible');await expect(card).toBeVisible();
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 expect(await card.evaluate(el=>window.getComputedStyle(el).direction)).toBe('rtl');
 await expect(dot).toHaveAttribute('aria-label',/خدمات/);await expect(card).toHaveAttribute('aria-label',/فتح التفاصيل/);
});

test('expanded place pill keeps its round end concentric on the first click',async({page})=>{
 await page.route('https://**/*',route=>route.abort());await page.goto('/map?lang=it&vista=2d');
 const dot=page.locator('.place-target').first();await expect(dot).toBeVisible();await expect(dot.locator('img')).toBeVisible();
 const before=await dot.boundingBox();await dot.click();
 const root=dot.locator('..'),pill=root.locator('.place-pill'),card=root.locator('.place-card');
 await expect(pill).toBeVisible();const circle=await dot.boundingBox(),box=await pill.boundingBox(),text=await card.boundingBox();
 expect(Math.abs(circle.y+circle.height/2-(box.y+box.height/2))).toBeLessThan(1);
 expect(Math.abs(text.y+text.height/2-(box.y+box.height/2))).toBeLessThan(1);
 expect(Math.abs(circle.height-box.height)).toBeLessThan(1);
 expect(Math.abs(circle.x+circle.width/2-(before.x+before.width/2))).toBeLessThan(1);
 const disc=await dot.locator('.place-dot').boundingBox();expect(disc.height).toBe(44);expect(box.height-disc.height).toBeGreaterThanOrEqual(16);
 expect(Math.abs(disc.y+disc.height/2-box.y-box.height/2)).toBeLessThan(1);
 const radius=await pill.evaluate(el=>window.getComputedStyle(el).borderRadius);expect(parseFloat(radius)).toBeGreaterThanOrEqual(999);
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
