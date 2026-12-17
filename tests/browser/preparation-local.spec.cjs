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
