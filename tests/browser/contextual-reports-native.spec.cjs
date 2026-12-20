/** Real PostgreSQL/B101/HTTP composition; only external basemap requests are blocked. */
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const pid='99000000-0000-0000-0000-000000000001',item='99100000-0000-0000-0000-000000000020';
test('native field source to two-field proposal to one queue item and independent decisions',async({page},info)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.route('https://**/*',route=>route.abort());
 await page.goto('/map?lang=it&vista=2d&catalogue='+encodeURIComponent('trial/'+pid));
 await page.locator('#view-toggle').click();await page.locator('#service-query').fill('Citation fixture');await expect(page.locator('#list-count')).toHaveText('1');await page.locator('#poi-list .poi-item').click();
 const ref=page.locator('[data-map-field-group="description"] .map-field-reference');await ref.click();
 const passage=page.locator('[data-evidence-passage]');await expect(passage.locator('option')).toHaveCount(3);
 const quote=page.locator('.map-evidence-dialog blockquote');await expect(quote).toBeVisible();
 const excerpts=[await quote.innerText()],selected=await passage.inputValue();
 for(const value of await passage.locator('option').evaluateAll(options=>options.map(option=>option.value))){
  if(value===selected)continue;
  const previous=await quote.innerText();await passage.selectOption({value});
  await expect(quote).not.toHaveText(previous);await expect(quote).toBeVisible();excerpts.push(await quote.innerText());
 }
 expect(excerpts).toEqual(expect.arrayContaining(['Literal source fragment','Interpreted source quotation','Alternative source quotation']));
 await page.keyboard.press('Escape');
 const popupTimes=[];for(let i=0;i<15;i++){const started=performance.now();await page.locator('#detail-content [data-map-report]').click();await expect(page.locator('.map-report-dialog [data-map-report-form]')).toBeVisible();popupTimes.push(performance.now()-started);await page.keyboard.press('Escape');}
 popupTimes.sort((a,b)=>a-b);fs.writeFileSync('/private/tmp/egi-map-c06-popup-performance.json',JSON.stringify({samples:15,median_ms:popupTimes[7],p95_ms:popupTimes[14],environment:'Apple M4; real Chromium, owned PostgreSQL18 and loopback HTTP; click-to-form with Playwright polling overhead; no equivalent popup in base; no physical phone/GPU claim'}));
 await page.locator('#detail-content [data-map-report]').click();const modal=page.locator('.map-report-dialog[open]');await expect(modal).toContainText('Citation fixture');
 for(const [key,correction] of [['common/description','Native proposed description'],['card/provider','Native proposed provider']]){const field=modal.locator('[data-report-field="'+key+'"]');await field.locator('[data-report-select]').check();await field.locator('[data-entry-correction]').fill(correction);}
 await modal.locator('[type="submit"]').click();const received=page.waitForResponse(response=>response.url().endsWith('/segnalazioni/contestuali')&&response.request().method()==='POST');await modal.locator('[data-report-send]').click();const response=await received;expect(response.status()).toBe(200);const receipt=await response.json();await expect(modal.locator('[data-report-status]')).toContainText('ricevuta nella coda');await page.screenshot({path:info.outputPath('native-receipt.png')});await page.keyboard.press('Escape');await expect(page.locator('#sec-info')).toContainText('Original description');
 await page.goto('/community/preparazioni/'+pid+'/segnalazioni');await expect(page.locator('a[href="'+receipt.management_href+'"]')).toHaveCount(1);await page.locator('a[href="'+receipt.management_href+'"]').click();
 for(const [entry,outcome] of [[0,'accepted'],[1,'rejected']]){const field=page.locator('[data-report-entry="'+entry+'"]');await field.locator('select').selectOption(outcome);await field.locator('textarea').fill('Native explicit independent decision');await field.locator('[type="submit"]').click();await expect(field.locator('[data-report-entry-form]')).toBeHidden();}
 await page.reload();await expect(page.locator('[data-report-entry="0"] [data-entry-current]')).toHaveText('Proposta accolta');await expect(page.locator('[data-report-entry="1"] [data-entry-current]')).toHaveText('Proposta non accolta');await expect(page.locator('[data-report-state]')).toHaveText('Aperta');await page.screenshot({path:info.outputPath('native-moderation.png')});expect(receipt.item_id).toBe(item);expect(errors).toEqual([]);
});
