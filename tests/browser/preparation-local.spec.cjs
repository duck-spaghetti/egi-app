/** Actual production local build: scoped root editor, durable retry and navigation. */
const {test,expect}=require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const PID='96000000-0000-0000-0000-000000000001';
const path=require('node:path');
test.beforeEach(async({context})=>{
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.hostname!=='127.0.0.1'||url.port!=='55125')throw Error('non-fixture network refused');
  await route.continue();
 });
});
test('lost response retains the same receipt and saves before navigation',async({page})=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/community/catalogo?preparation='+PID+'&scheda=context-root');
 await expect(page.locator('#selected-title')).toBeVisible();
 await page.locator('#tab-edit').click();
 await page.getByRole('textbox',{name:'Nome del servizio',exact:true}).fill('Browser durable root');
 const bodies=[];let lost=true;
 await page.route('**/api/queue/draft*',async route=>{
  bodies.push(route.request().postDataJSON());
  const response=await route.fetch();
  if(lost){lost=false;expect(response.status()).toBe(200);await route.fulfill({status:503,contentType:'application/json',body:'{"error":"fixture_lost_response"}'});}
  else await route.fulfill({response});
 });
 await page.locator('#save').click();
 await expect(page.locator('#message')).toContainText(/incerto|confermato/i);
 await page.getByRole('link',{name:'Preparazioni',exact:true}).click();
 await expect(page).toHaveURL(/\/community\/preparazioni$/);
 expect(bodies).toHaveLength(2);expect(bodies[1]).toEqual(bodies[0]);
 await page.goto('/community/catalogo?preparation='+PID+'&scheda=context-root');
 await expect(page.locator('#selected-title')).toHaveText('Browser durable root');
 await page.locator('#tab-edit').click();
 await expect(page.getByRole('textbox',{name:'Nome del servizio',exact:true})).toHaveValue('Browser durable root');
 await expect(page.locator('#publish')).toBeDisabled();
 expect(errors).toEqual([]);
 await page.screenshot({path:path.resolve('.local/egi_lane_b_context/editor.png'),fullPage:true});
});
test('explicit invalid context never presents the default aggregate',async({page})=>{
 const response=await page.goto('/community/catalogo?preparation=invalid');
 expect(response.status()).toBe(422);
 await expect(page.locator('body')).not.toContainText('Context aggregate');
});
test('another tab warns and cannot overwrite a stale dirty draft on navigation',async({page,context})=>{
 const target='/community/catalogo?preparation='+PID+'&scheda=context-root';
 await page.goto(target);
 await page.locator('#tab-edit').click();
 const second=await context.newPage();await second.goto(target);await second.locator('#tab-edit').click();
 await second.getByRole('textbox',{name:'Nome del servizio',exact:true}).fill('Uncommitted second tab');
 await page.getByRole('textbox',{name:'Nome del servizio',exact:true}).fill('Committed first tab');
 await page.locator('#save').click();
 await expect(page.locator('#message')).toContainText('ricevuta');
 await expect(second.locator('#community-context-warning')).toContainText('altra scheda');
 await expect(second.getByRole('textbox',{name:'Nome del servizio',exact:true})).toHaveValue('Uncommitted second tab');
 await second.getByRole('link',{name:'Preparazioni',exact:true}).click();
 await expect(second.locator('#message')).toContainText(/modificata altrove/i);
 await expect(second).toHaveURL(/\/community\/catalogo\?/);
 await expect(second.getByRole('textbox',{name:'Nome del servizio',exact:true})).toHaveValue('Uncommitted second tab');
 await second.close({runBeforeUnload:false});
});
test('denied preference storage leaves explicit preparation usable',async({page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(globalThis,'sessionStorage',{get(){throw new DOMException('Denied','SecurityError');}});
 });
 await page.goto('/community/catalogo?preparation='+PID+'&scheda=context-root');
 await expect(page.locator('#selected-title')).toBeVisible();
 await expect(page.locator('#community-context-error')).toBeHidden();
});
test('explicit union creates one derived preparation and retains historical origin links',async({page})=>{
 await page.goto('/community/preparazioni');
 await page.getByText('Unisci preparazioni compatibili', {exact:true}).click();
 await expect(page).toHaveTitle('Preparazioni · EGI');
 await page.locator('[name="title"]').fill('Browser derived');
 await page.locator('[name="parent"][value="'+PID+'"]').check();
 await page.locator('[name="parent"][value="96000000-0000-0000-0000-000000000002"]').check();
 await expect(page.getByLabel('Includi Archived context',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Prepara anteprima',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Anteprima della preparazione derivata',exact:true})).toBeVisible();
 const bodies=[];let lost=true;
 await page.route('**/unioni/*/conferma',async route=>{
  bodies.push(route.request().postDataJSON());const response=await route.fetch();
  if(lost){lost=false;expect(response.status()).toBe(200);await route.fulfill({status:503,contentType:'application/json',body:'{"error":"fixture_lost_response"}'});}
  else await route.fulfill({response});
 });
 await page.getByRole('button',{name:'Conferma creazione della derivata',exact:true}).click();
 await expect(page.locator('#union-message')).toContainText('Esito non confermato');
 await page.getByRole('button',{name:'Conferma creazione della derivata',exact:true}).click();
 expect(bodies).toHaveLength(2);expect(bodies[1]).toEqual(bodies[0]);
 await expect(page.getByRole('link',{name:'Apri la preparazione derivata',exact:true})).toBeVisible();
 await page.reload();
 await expect(page.getByRole('link',{name:'Apri la preparazione derivata',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Apri la preparazione derivata',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Browser derived',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Committed first tab',exact:true}).click();
 await page.getByRole('textbox',{name:'Nome del servizio',exact:true}).fill('Private browser corrected');
 await page.getByRole('textbox',{name:'Motivo della modifica',exact:true}).fill('Correzione nella sola derivata');
 await page.getByRole('button',{name:'Salva nella preparazione',exact:true}).click();
 await expect(page.locator('#preparation-item-message')).toContainText('Versione privata salvata');
 await expect(page.locator('#preparation-item-number')).toHaveText('2');
 await page.reload();
 await expect(page.getByRole('textbox',{name:'Nome del servizio',exact:true})).toHaveValue('Private browser corrected');
 await page.getByRole('link',{name:'Consulta l’origine esatta',exact:true}).click();
 await expect(page.locator('#preparation-item-title')).toHaveText('Committed first tab');
 await expect(page.getByText('Versione storica conservata',{exact:false})).toBeVisible();
 await expect(page.getByRole('link',{name:'Apri nell’editor',exact:true})).toHaveCount(0);
});
test('canonical overlap stays explicit until a private kept and retired decision',async({page})=>{
 await page.goto('/community/preparazioni');
 await page.getByText('Unisci preparazioni compatibili', {exact:true}).click();
 await expect(page).toHaveTitle('Preparazioni · EGI');
 await page.locator('[name="title"]').fill('Browser overlap');
 await page.locator('[name="parent"][value="'+PID+'"]').check();
 await page.getByLabel('Includi Context derived',{exact:true}).check();
 await page.getByRole('button',{name:'Prepara anteprima',exact:true}).click();
 await expect(page.locator('#union-preview')).toContainText('1 gruppi condividono');
 await page.getByRole('button',{name:'Conferma creazione della derivata',exact:true}).click();
 await page.getByRole('link',{name:'Apri la preparazione derivata',exact:true}).click();
 const kept=await page.locator('[name="kept"] option').nth(1).getAttribute('value');
 const retired=await page.locator('[name="retired"] option').nth(2).getAttribute('value');
 await page.locator('[name="kept"]').selectOption(kept);await page.locator('[name="retired"]').selectOption(retired);
 await expect(page.locator('#identity-comparison article')).toHaveCount(2);
 await page.getByRole('textbox',{name:'Motivo della decisione',exact:true}).fill('Stesso servizio, confronto esplicito delle due origini');
 page.on('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Conferma decisione nella derivata',exact:true}).click();
 await expect(page.locator('#identity-message')).toContainText('Conflitto sullo stesso servizio risolto nella derivata');
 await page.getByRole('link',{name:'Ricarica la preparazione',exact:true}).click();
 await expect(page.getByText('Ritirata dalla preparazione · storico conservato',{exact:true})).toBeVisible();
 const destination=new URL(page.url());destination.searchParams.set('item',retired);await page.goto(destination.href);
 await expect(page.getByText('Ritirata dalla preparazione · storico conservato.',{exact:true})).toBeVisible();
 await expect(page.locator('#preparation-item-editor')).toHaveCount(0);
});
test('library union controls remain readable in a narrow viewport',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/community/preparazioni');
 await expect(page.getByRole('heading',{name:'Preparazioni',exact:true})).toBeVisible();
 const size=await page.evaluate(()=>({width:globalThis.document.documentElement.clientWidth,scroll:globalThis.document.documentElement.scrollWidth}));
 expect(size.scroll).toBeLessThanOrEqual(size.width+1);
 await page.screenshot({path:path.resolve('.local/egi_lane_b_context/library-mobile.png'),fullPage:true});
 await page.getByRole('link',{name:/Browser derived/}).first().click();
 await page.getByRole('link',{name:'Private browser corrected',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'Nome del servizio',exact:true})).toBeVisible();
 const editor=await page.evaluate(()=>({width:globalThis.document.documentElement.clientWidth,scroll:globalThis.document.documentElement.scrollWidth}));
 expect(editor.scroll).toBeLessThanOrEqual(editor.width+1);
 await page.screenshot({path:path.resolve('.local/egi_lane_b_context/derived-mobile.png'),fullPage:true});
});
test('union keeps parent selection beyond the displayed library page',async({page})=>{
 await page.goto('/community/preparazioni?limit=1');
 await page.getByText('Unisci preparazioni compatibili', {exact:true}).click();
 await page.getByRole('textbox',{name:'Nome della nuova preparazione',exact:true}).fill('Across pages');
 await page.getByRole('button',{name:'Altre preparazioni di lavoro',exact:true}).click();
 await page.getByLabel('Includi Context aggregate',{exact:true}).check();
 await page.getByLabel('Includi Empty independent fixture',{exact:true}).check();
 await page.getByRole('button',{name:'Prepara anteprima',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Anteprima della preparazione derivata',exact:true})).toBeVisible();
 await expect(page.locator('#union-preview')).toContainText('Context aggregate');
 await expect(page.locator('#union-preview')).toContainText('Empty independent fixture');
});
test('library actions stack without broken labels at 320px and 200 percent text',async({page})=>{
 await page.addInitScript(()=>globalThis.localStorage.setItem('egi-text-zoom','200'));
 await page.setViewportSize({width:320,height:844});
 await page.goto('/community/preparazioni?limit=1');
 await page.getByText('Unisci preparazioni compatibili', {exact:true}).click();
 const action=page.locator('.preparation-line-action').first();
 await expect(action).toHaveText('Apri →');
 const boxes=await action.evaluate(node=>{
  const title=node.previousElementSibling.getBoundingClientRect(),value=node.getBoundingClientRect();
  const range=globalThis.document.createRange();range.selectNodeContents(node);
  return {titleBottom:title.bottom,actionTop:value.top,lines:range.getClientRects().length,font:parseFloat(globalThis.getComputedStyle(node).fontSize)};
 });
 expect(boxes.font).toBeGreaterThanOrEqual(28);
 expect(boxes.actionTop).toBeGreaterThanOrEqual(boxes.titleBottom-1);expect(boxes.lines).toBe(1);
 await page.getByRole('button',{name:'Altre preparazioni di lavoro',exact:true}).click();
 await expect(page.getByLabel('Includi Context aggregate',{exact:true})).toBeVisible();
 const sizes=await page.evaluate(()=>({width:globalThis.document.documentElement.clientWidth,scroll:globalThis.document.documentElement.scrollWidth}));
 expect(sizes.scroll).toBeLessThanOrEqual(sizes.width+1);
 await page.screenshot({path:path.resolve('.local/egi_lane_b_context/library-320-text200.png'),fullPage:true});
});
test('C mobile panel waits for B save approval and stays open on denial',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 let approvals=0,deny=true;await page.exposeFunction('recordNavigationApproval',()=>{approvals++;});
 await page.goto('/community/catalogo?preparation='+PID+'&scheda=context-root');
 await page.locator('#tab-edit').click();
 await page.getByRole('textbox',{name:'Nome del servizio',exact:true}).fill('Mobile approved root');
 await page.evaluate(()=>globalThis.document.getElementById('community-navigation').addEventListener('egi:community-navigation-approved',()=>globalThis.recordNavigationApproval()));
 await page.route('**/api/queue/draft*',async route=>{
  if(deny)await route.fulfill({status:422,contentType:'application/json',body:'{"error":"invalid_request"}'});
  else await route.continue();
 });
 await page.locator('[data-nav-toggle]').click();
 const nav=page.locator('#community-navigation'),link=nav.getByRole('link',{name:'Preparazioni',exact:true});
 await link.click();
 await expect(page.locator('#message')).toContainText('Salvataggio rifiutato');
 await expect(nav).toBeVisible();await expect(link).toBeFocused();
 await expect(page).toHaveURL(/\/community\/catalogo\?/);expect(approvals).toBe(0);
 await expect(page.getByRole('textbox',{name:'Nome del servizio',exact:true})).toHaveValue('Mobile approved root');
 deny=false;await link.click();
 await expect(page).toHaveURL(/\/community\/preparazioni$/);
 await expect.poll(()=>approvals).toBe(1);
});
