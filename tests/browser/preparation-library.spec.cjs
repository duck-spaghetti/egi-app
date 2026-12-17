/** Production B library/router with the pinned C shell and real synthetic DB rows. */
const {test,expect}=require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const path=require('node:path');
test.beforeEach(async({context})=>{
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.hostname!=='127.0.0.1'||url.port!=='55123')throw Error('non-fixture network refused');
  await route.continue();
 });
});
test('real library, pinned shell and read-only retained preparation',async({page})=>{
 await page.goto('/community/preparazioni');
 await expect(page.getByRole('heading',{name:'Preparazioni',exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'Preparazioni',exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'Pubblicazione',exact:true})).toHaveCount(0);
 const cookies=await page.context().cookies();
 expect(cookies.find(cookie=>cookie.name==='egi_community_local').httpOnly).toBe(true);
 await page.screenshot({path:path.resolve('.local/egi_lane_b_library/desktop.png'),fullPage:true});
 await page.getByRole('link',{name:/Concurrent C/}).first().click();
 await expect(page.getByRole('heading',{name:'Concurrent C',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Tutte le preparazioni'}).click();
 await page.getByRole('link',{name:/Archived source/}).first().click();
 await expect(page.getByText(/Archivio conservato · sola lettura/)).toBeVisible();
 await page.getByText('Retained <script>source</script>',{exact:true}).click();
 await expect(page.getByText(/Read-only prior preparation/)).toBeVisible();
 expect(await page.locator('form').count()).toBe(0);
});
test('narrow library remains readable and exposes no fake publication action',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/community/preparazioni');
 await expect(page.getByRole('heading',{name:'Preparazioni',exact:true})).toBeVisible();
 const size=await page.evaluate(()=>({width:globalThis.document.documentElement.clientWidth,scroll:globalThis.document.documentElement.scrollWidth}));
 expect(size.scroll).toBeLessThanOrEqual(size.width+1);
 await page.screenshot({path:path.resolve('.local/egi_lane_b_library/mobile.png'),fullPage:true});
 await page.getByRole('link',{name:/Archived source/}).first().click();
 await expect(page.getByText(/sola lettura/).first()).toBeVisible();
 const archiveSize=await page.evaluate(()=>({width:globalThis.document.documentElement.clientWidth,scroll:globalThis.document.documentElement.scrollWidth}));
 expect(archiveSize.scroll).toBeLessThanOrEqual(archiveSize.width+1);
});
