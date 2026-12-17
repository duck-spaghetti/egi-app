/** Real Rome UI acceptance only: synthetic page counts cannot satisfy this suite. */
const {test, expect} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
const fs = require('node:fs');
const crypto = require('node:crypto');
/* global document */
const proof = JSON.parse(fs.readFileSync(process.env.EGI_CATALOGUE_REAL_PROOF, 'utf8'));
const target = new URL(process.env.EGI_CATALOGUE_REAL_URL);
if (proof.source_dump_sha256 !== '6c8d7cad2ae9abfdca00423fb6111b2ee48f956dffc3cd552906addae39dbf57' ||
    proof.data_kind !== 'restored_rome' || proof.counts?.services_total !== 1785 ||
    proof.counts.services_with_point + proof.counts.services_without_point !== 1785 ||
    !proof.trial_context_key || !proof.published_context_key || !/^[0-9a-f]{64}$/.test(proof.row_ids_sha256 || '') ||
    !Number.isInteger(proof.published_services_total) || typeof proof.published_fingerprint !== 'string' ||
    !/^[0-9a-f]{40}$/.test(proof.application_revision || '')) {
  throw new Error('Verified dump provenance, distinct SQL inventory and context identities are required');
}
if (proof.application_state === 'composed_working_snapshot' &&
    (!/^[0-9a-f]{64}$/.test(proof.composition_sha256 || '') || !Number.isInteger(proof.composition_files_verified))) {
  throw new Error('Working composition requires a verified producer file manifest');
}
for (const key of ['with_point_entry_id', 'without_point_entry_id']) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(proof[key] || '')) throw new Error('SQL-owned point/no-point sample IDs are required');
}
function url(context) {
  const result = new URL(target.href); result.searchParams.set('catalogue', context);
  return result.pathname + result.search;
}
async function ready(page, context) {
  await expect(page.locator('#local-catalogue-summary')).toHaveAttribute('data-state', 'ready', {timeout: 30000});
  await expect(page.locator('#local-catalogue')).toHaveValue(context);
}
async function list(page) {
  if (await page.locator('#list-view').getAttribute('aria-hidden') === 'true') await page.locator('#view-toggle').click();
  await expect(page.locator('#list-view')).toHaveAttribute('aria-hidden', 'false');
}
async function filters(page) {
  if (!await page.locator('#local-catalogue').isVisible()) await page.getByRole('button', {name: 'Filtri', exact: true}).click();
  await expect(page.locator('#local-catalogue')).toBeVisible();
}
const runtimeErrors = new WeakMap();
test.beforeEach(async ({page}) => {
  const errors = []; runtimeErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const request = route.request(), address = new URL(request.url());
    if (address.origin === target.origin) {
      if (request.method() !== 'GET' && /\/(?:pubblica|publish|publication|restore|withdraw)(?:\/|$)/.test(address.pathname)) {
        throw new Error('Data publication/restore is excluded from this preview');
      }
      return route.continue();
    }
    if (request.method() === 'GET' && address.hostname === 'tile.openstreetmap.org' && /^\/\d+\/\d+\/\d+\.png$/.test(address.pathname)) return route.continue();
    return route.abort();
  });
});
test.afterEach(async ({page}, info) => {
  const errors = runtimeErrors.get(page) || [];
  await info.attach('runtime-errors.json', {body:JSON.stringify(errors), contentType:'application/json'});
  expect(errors).toEqual([]);
});
test('all 1785 real distinct cards remain consultable and counted in the list', async ({page}, info) => {
  const start = Date.now();
  await page.goto(url(proof.trial_context_key));
  await ready(page, proof.trial_context_key);
  await expect(page.locator('#local-catalogue-summary')).toContainText('Catalogo di prova');
  await expect(page.locator('#local-catalogue-summary')).toContainText('1785 servizi totali');
  await expect(page.locator('#local-catalogue-summary')).toContainText(proof.counts.services_with_point + ' con punto');
  await expect(page.locator('#local-catalogue-summary')).toContainText(proof.counts.services_without_point + ' senza punto');
  await expect.poll(async () => await page.locator('#map .place-marker').count() + await page.locator('#map .marker-cluster').count()).toBeGreaterThan(0);
  const visibleMarkers = await page.locator('#map .place-marker').count();
  const visibleClusters = await page.locator('#map .marker-cluster').count();
  expect(visibleMarkers + visibleClusters).toBeGreaterThan(0);
  await list(page);
  await expect(page.locator('#list-count')).toHaveText('1785');
  const ids = await page.locator('#poi-list .service-list-item[data-id]').evaluateAll(nodes => nodes.map(node => node.dataset.id));
  expect(ids).toHaveLength(1785);
  expect(new Set(ids).size).toBe(1785);
  await page.evaluate(() => new Promise(globalThis.requestAnimationFrame));
  const readyMs = Date.now() - start;
  const digest = crypto.createHash('sha256').update([...ids].sort().join('\n')).digest('hex');
  expect(digest).toBe(proof.row_ids_sha256);
  await info.attach('real-list-coverage.json', {body: JSON.stringify({distinct: ids.length, id_set_sha256: digest,
    ready_ms_single_sample: readyMs, visible_marker_elements: visibleMarkers, visible_clusters: visibleClusters, counts: proof.counts, source_dump_sha256: proof.source_dump_sha256}), contentType: 'application/json'});
  await page.screenshot({path: info.outputPath('real-rome-list.png')});
});
for (const [kind, field] of [['with-point', 'with_point_entry_id'], ['without-point', 'without_point_entry_id']]) {
  test(`real ${kind} card opens and preserves its authorized Community target`, async ({page}) => {
    await page.goto(url(proof.trial_context_key)); await ready(page, proof.trial_context_key); await list(page);
    await page.locator(`#poi-list .service-list-item[data-id="${proof[field]}"] .poi-item`).click();
    await expect(page.locator('#sheet-detail')).toHaveClass(/shown/);
    const link = page.locator('#detail-content a.open-community');
    await expect(link).toBeVisible();
    const destination = new URL(await link.getAttribute('href'), target.origin);
    expect(destination.origin).toBe(target.origin);
    expect(destination.pathname).toMatch(/^\/community\/preparazioni\//);
    expect(destination.searchParams.get('item')).toBe(proof[field]);
    expect(destination.searchParams.get('catalogue')).toBe(proof.trial_context_key);
    await expect(page.locator('#detail-content a[href*="/contribuisci"]')).toHaveCount(0);
    if (kind === 'without-point') await expect(page.locator('#detail-top')).toContainText(/Posizione non disponibile|Posizione temporaneamente non disponibile/);
    await link.click();
    await expect(page).toHaveURL(actual => actual.origin === destination.origin && actual.pathname === destination.pathname &&
      [...destination.searchParams].every(([key, value]) => actual.searchParams.get(key) === value) &&
      [...actual.searchParams.keys()].every(key => destination.searchParams.has(key) || key === 'return'));
    await expect(page.locator('#community-navigation')).toHaveCount(1);
    const back = page.locator('#community-navigation a.map-return');
    const mapReturn = new URL(await back.getAttribute('href'), target.origin);
    expect(mapReturn.origin).toBe(target.origin); expect(mapReturn.pathname).toBe('/map');
    await back.click();
    await ready(page, proof.trial_context_key);
  });
}
test('trial to published and back clears the old selection and retains scoped counts', async ({page}, info) => {
  await page.goto(url(proof.trial_context_key)); await ready(page, proof.trial_context_key); await filters(page);
  await page.locator('#local-catalogue').selectOption(proof.published_context_key);
  await ready(page, proof.published_context_key);
  await expect(page.locator('#local-catalogue-summary')).toContainText('Catalogo pubblicato');
  await expect(page.locator('#local-catalogue-summary')).toContainText(proof.published_services_total + ' servizi totali');
  await expect(page.locator('#sheet-detail')).not.toHaveClass(/shown/);
  await filters(page);
  await page.locator('#local-catalogue').selectOption(proof.trial_context_key);
  await ready(page, proof.trial_context_key);
  await expect(page.locator('#local-catalogue-summary')).toContainText('1785 servizi totali');
  await info.attach('publication-before.json', {body: JSON.stringify({published_fingerprint_before: proof.published_fingerprint}), contentType: 'application/json'});
  // The owned runner must re-read this SQL fingerprint after the browser, separately.
});
test('real selector and summary remain usable at 320px with 200 percent text', async ({page}, info) => {
  await page.setViewportSize({width: 320, height: 844});
  await page.addInitScript(() => globalThis.localStorage.setItem('egi-text-zoom', '200'));
  await page.goto(url(proof.trial_context_key)); await ready(page, proof.trial_context_key); await filters(page);
  expect(await page.locator('#local-catalogue').count()).toBe(1);
  expect(await page.evaluate(() => globalThis.getComputedStyle(document.documentElement).getPropertyValue('--egi-text-scale').trim())).toBe('2');
  const identity = await page.locator('.map-wordmark').boundingBox();
  const controls = await page.locator('.map-topbar-controls').boundingBox();
  expect(identity.x + identity.width <= controls.x + 1 || identity.y + identity.height <= controls.y + 1).toBe(true);
  const box = await page.locator('#local-catalogue').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(321);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path: info.outputPath('real-selector-320-text200.png')});
});


test('generic Community entry uses the authorized descriptor rather than a guessed service ID', async ({page}) => {
  await page.goto(url(proof.trial_context_key)); await ready(page, proof.trial_context_key);
  await page.locator('[data-sheet="settings"]').click();
  const entry = page.locator('#open-community');
  const destination = new URL(await entry.getAttribute('href'), target.origin);
  expect(destination.origin).toBe(target.origin);
  expect(destination.pathname).toBe('/community/preparazioni/' + proof.preparation_id);
  expect(destination.searchParams.get('catalogue')).toBe(proof.trial_context_key);
  expect(destination.searchParams.has('servizio')).toBe(false);
  expect(destination.searchParams.has('item')).toBe(false);
  await entry.click();
  await expect(page).toHaveURL(actual => actual.origin === destination.origin && actual.pathname === destination.pathname &&
      [...destination.searchParams].every(([key, value]) => actual.searchParams.get(key) === value) &&
      [...actual.searchParams.keys()].every(key => destination.searchParams.has(key) || key === 'return'));
  const back = page.locator('#community-navigation a.map-return');
  await back.click(); await ready(page, proof.trial_context_key);
});
