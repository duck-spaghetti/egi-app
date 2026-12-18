/** Render B116's real WIP published projection without fabricating API/geographic facts. */
const {test, expect} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const fs = require('node:fs'), crypto = require('node:crypto');
/* global window, document */
if (!process.env.EGI_B116_ENVELOPE || !process.env.EGI_B116_VIEW_MODEL) throw Error('Provide B’s actual published SQL export and app view model');
const sourceBytes = fs.readFileSync(process.env.EGI_B116_ENVELOPE), modelBytes = fs.readFileSync(process.env.EGI_B116_VIEW_MODEL);
const source = JSON.parse(sourceBytes), model = JSON.parse(modelBytes);
if (source.synthetic !== true || model.schema_version !== 1 || model.target_kind !== 'published' ||
    model.service_id !== source.detail.item.service_id || model.item_version_id !== source.detail.item.service_revision_id) throw Error('Correlated synthetic published provider exports required');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const provenance = {source_sha256: sha(sourceBytes), model_sha256: sha(modelBytes), evaluated_at: source.evaluated_at,
  producer_state: 'WIP export; no final provider pin supplied', http_integration: false, db_started: false};

for (const width of [1366, 320]) {
  test(`B116 published specific facts preserve empty overrides and common values at ${width}px`, async ({page}, testInfo) => {
    const mutations = [], errors = [];
    await page.setViewportSize({width, height: 900});
    if (width === 320) await page.addInitScript(() => window.localStorage.setItem('egi-text-zoom', '200'));
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (!['GET', 'HEAD'].includes(request.method())) {mutations.push(request.method()); return route.abort();}
      return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    });
    await page.goto('/community');
    await page.evaluate(async envelope => {
      const {createSiteSelector} = await import('/static/js/features/community/site-selector.js');
      const {renderSiteFacts} = await import('/static/js/features/community/site-facts.js');
      document.body.innerHTML = '<main style="margin:12px;max-width:560px"><h1>Sedi del pubblicato sintetico B116</h1><div id="provider-site-choice"></div><div id="provider-site-facts"></div></main>';
      window.providerModel = envelope;
      window.providerChoices = [];
      const sites = envelope.sites.map(site => ({id: site.binding_id, label: site.label, address: site.address, geography: site.geography}));
      const selector = createSiteSelector({host: document.getElementById('provider-site-choice'), onSelect: id => {
        window.providerChoices.push(id);
        selector.update({sites, selectedId: id});
        document.getElementById('provider-site-facts').innerHTML = renderSiteFacts({common: envelope.common, site: envelope.sites.find(site => site.binding_id === id)});
      }});
      selector.update({sites});
    }, model);
    await page.addStyleTag({url: '/static/css/components/site-selector.css'});
    await page.addStyleTag({url: '/static/community/r2-card.css'});
    if (width === 320) await page.addStyleTag({content: 'body {font-size:200%}'});
    const select = page.getByLabel('Sede del servizio', {exact: true}), facts = page.locator('#provider-site-facts');
    await expect(select).toHaveValue('');
    await expect(select.locator('option')).toHaveCount(model.sites.length + 1);
    const cleared = model.sites.find(site => site.specific.schedules?.length === 0 && site.specific.contacts?.length === 0);
    const school = model.sites.find(site => site.geometry === null);
    expect(cleared).toBeTruthy(); expect(school).toBeTruthy();
    await select.selectOption(cleared.binding_id);
    const effectiveText = () => facts.evaluate(root => {const copy = root.cloneNode(true); copy.querySelectorAll('.service-site-common').forEach(node => node.remove()); return copy.textContent;});
    for (const absent of ['08:00', '10:00', 'P approved label', '+390612340000', 'School side entrance']) await expect.poll(effectiveText).not.toContain(absent);
    await expect(facts).toContainText('Common cost note');
    await facts.locator('.service-site-common > summary').click();
    await expect(facts.locator('.service-site-common')).toContainText('08:00–09:00');
    await expect(facts.locator('.service-site-common')).toContainText('P approved label');
    await page.screenshot({path: testInfo.outputPath(`clear-common-${width}.png`), fullPage: true});
    await select.selectOption(school.binding_id);
    for (const expected of ['10:00–12:00', 'P approved label', 'Published school phone', 'School side entrance', 'Gratuito']) await expect.poll(effectiveText).toContain(expected);
    await expect.poll(effectiveText).not.toContain('08:00–09:00');
    // null geography is unknown, not an accepted or missing state invented by C.
    await expect(page.locator('#provider-site-choice .geography-warning')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.evaluate(() => window.providerChoices)).toEqual([cleared.binding_id, school.binding_id]);
    expect(await page.evaluate(() => window.providerModel)).toEqual(model);
    await page.screenshot({path: testInfo.outputPath(`school-${width}.png`), fullPage: true});
    expect(errors).toEqual([]); expect(mutations).toEqual([]);
    expect(sha(fs.readFileSync(process.env.EGI_B116_ENVELOPE))).toBe(provenance.source_sha256);
    expect(sha(fs.readFileSync(process.env.EGI_B116_VIEW_MODEL))).toBe(provenance.model_sha256);
    await testInfo.attach('provider-provenance', {body: JSON.stringify(provenance), contentType: 'application/json'});
  });
}
