/** Consume B115's actual owned synthetic SQL payload through the unchanged C components. */
const {test, expect} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const fs = require('node:fs'), crypto = require('node:crypto');
/* global window, document */
if (!process.env.EGI_B115_ENVELOPE) throw Error('EGI_B115_ENVELOPE must name B’s actual owned synthetic SQL export');
const bytes = fs.readFileSync(process.env.EGI_B115_ENVELOPE);
const exported = JSON.parse(bytes);
if (exported.synthetic !== true || exported.schema_version !== 1 || !/^[a-f0-9]{40}$/.test(exported.b_database)) throw Error('A versioned synthetic provider export is required');
const hash = crypto.createHash('sha256').update(bytes).digest('hex');

test('real B115 SQL envelope retains explicit binding, site-specific facts and missing point', async ({page}) => {
  const mutations = [], errors = [];
  await page.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (!['GET', 'HEAD'].includes(request.method())) {mutations.push({url: url.pathname, method: request.method()}); return route.abort();}
    return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/community');
  await page.evaluate(async envelope => {
    const {createSiteSelector} = await import('/static/js/features/community/site-selector.js');
    const {renderSiteFacts} = await import('/static/js/features/community/site-facts.js');
    document.body.innerHTML = '<main style="margin:12px;max-width:560px"><h1>Sedi della scheda sintetica B115</h1><div id="provider-site-choice"></div><div id="provider-site-facts"></div></main>';
    const sites = envelope.sites.map(site => ({id: site.binding_id, label: site.label, address: site.address, geography: site.geography}));
    window.providerChoices = [];
    const component = createSiteSelector({host: document.getElementById('provider-site-choice'), onSelect: id => {
      window.providerChoices.push(id);
      component.update({sites, selectedId: id});
      document.getElementById('provider-site-facts').innerHTML = renderSiteFacts({common: envelope.common, site: envelope.sites.find(site => site.binding_id === id)});
    }});
    component.update({sites});
  }, exported.envelope);
  await page.addStyleTag({url: '/static/css/components/site-selector.css'});
  await page.addStyleTag({url: '/static/community/r2-card.css'});
  const select = page.getByLabel('Sede del servizio', {exact: true});
  await expect(select).toHaveValue('');
  await expect(select.locator('option')).toHaveCount(exported.expected.sites + 1);
  const missing = exported.envelope.sites.find(site => site.geography.state === 'missing');
  const placed = exported.envelope.sites.find(site => site.geography.latitude != null);
  expect(missing).toBeTruthy(); expect(placed).toBeTruthy();
  await select.selectOption(missing.binding_id);
  await expect(select).toHaveValue(missing.binding_id);
  await expect(page.locator('[data-site-summary]')).toContainText('Posizione non disponibile');
  await expect(page.locator('#provider-site-facts')).toContainText('Lezioni');
  await expect(page.locator('#provider-site-facts')).toContainText('Lunedi scuola');
  await expect(page.locator('#provider-site-facts')).toContainText('Ingresso laterale');
  expect(await page.evaluate(() => window.providerChoices)).toEqual([missing.binding_id]);
  await page.screenshot({path: '.local/egi_lane_c/b115-results/school-from-real-envelope.png', fullPage: true});
  await select.selectOption(placed.binding_id);
  await expect(page.locator('[data-site-summary]')).toContainText('Posizione da verificare');
  await expect(page.locator('#provider-site-facts')).not.toContainText('Lunedi scuola');
  await expect(page.locator('#provider-site-facts')).not.toContainText('Lezioni');
  await select.selectOption(missing.binding_id);
  await page.setViewportSize({width: 320, height: 900});
  await page.addStyleTag({content: 'body {font-size:200%}'});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path: '.local/egi_lane_c/b115-results/school-from-real-envelope-320.png', fullPage: true});
  expect(mutations).toEqual([]); expect(errors).toEqual([]);
  expect(crypto.createHash('sha256').update(fs.readFileSync(process.env.EGI_B115_ENVELOPE)).digest('hex')).toBe(hash);
  await test.info().attach('provider-provenance', {body: JSON.stringify({b_database: exported.b_database, envelope_sha256: hash,
    transport: exported.transport, expected: exported.expected, consumer_only: true, http_integration: false, db_started: false}), contentType: 'application/json'});
});
