/** Visible local navigation and map identity against synthetic production templates. */
const {test, expect} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
/* global window, document, localStorage, getComputedStyle, requestAnimationFrame */

test.beforeEach(async ({page}) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
});

test('desktop shell closes, reopens and persists across pages', async ({page}) => {
  await page.goto('/community?servizio=public-one');
  const panel = page.locator('#community-navigation');
  const toggle = page.locator('[data-nav-toggle]');
  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('link', {name: 'Preparazioni', exact: true})).toHaveAttribute('href', '/community/preparazioni?servizio=public-one');
  await expect(panel.locator('[data-context-switch]')).toHaveText(/Scegli catalogo o preparazione/);
  await expect(panel.locator('.egi-context-hint')).toBeVisible();
  await expect(panel.locator('.egi-nav-unavailable').filter({hasText: 'Amministrazione'})).toBeVisible();
  await toggle.click();
  await expect(panel).not.toBeVisible();
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-label', 'Apri navigazione');
  await toggle.click();
  await page.getByRole('link', {name: 'Preparazioni', exact: true}).click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('link', {name: 'Preparazioni', exact: true})).toHaveAttribute('aria-current', 'page');
});

test('Lavora su names the context, scopes its sections and switches preparation', async ({page}) => {
  await page.goto('/community?preparation=p-1');
  const panel = page.locator('#community-navigation');
  const context = panel.locator('.egi-nav-context');
  await expect(context.locator('[data-context-switch]')).toHaveText(/Preparazione\s*Roma · prova/);
  await expect(context.locator('nav a')).toHaveText(['Panoramica', 'Consulta', 'Moderazione2', 'Cronologia']);
  await expect(context.locator('[data-nav-count]')).toHaveAttribute('aria-label', '2 segnalazioni da valutare');
  await expect(context.getByRole('link', {name: /Moderazione/})).toHaveAttribute('href', '/community/catalogo?preparation=p-1&vista=coda');
  await expect(context.getByRole('link', {name: 'Consulta', exact: true})).toHaveAttribute('href', '/community/consulta?preparation=p-1');
  await expect(context.getByRole('link', {name: 'Panoramica', exact: true})).toHaveAttribute('href', '/community/preparazioni/p-1');
  await context.locator('[data-context-switch]').click();
  const options = context.locator('[data-context-list]');
  await expect(options.locator('.egi-context-group')).toHaveText(['Cataloghi', 'Preparazioni', 'Archivio']);
  await expect(options.locator('span.egi-context-option')).toHaveText(/Catalogo pubblicato\s*Pubblicazione non ancora disponibile/);
  await expect(options.locator('a[aria-current]')).toHaveText(/Roma · prova/);
  await expect(options.getByRole('listitem').filter({hasText: 'Lazio'})).toHaveAttribute('href', '/community/preparazioni/p-2');
  await context.locator('[data-context-search]').fill('lazio');
  await expect(options.locator('.egi-context-option')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(context.locator('[data-context-picker]')).toBeHidden();
  await page.goto('/community?preparation=p-old');
  await expect(context.locator('nav a')).toHaveText(['Panoramica']);
  await expect(context.locator('.egi-nav-unavailable')).toContainText('Consulta, moderazione e cronologia');
});

test('the overview lists every allowed context with its state', async ({page}) => {
  await page.goto('/community');
  await expect(page.getByRole('heading', {name: 'Su cosa vuoi lavorare?'})).toBeVisible();
  const overview = page.locator('[data-context-overview]');
  await expect(overview.locator('.context-group h2')).toHaveText(['Cataloghi', 'Preparazioni', 'Archivio']);
  const cards = overview.locator('.context-card');
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(0)).toHaveAttribute('aria-disabled', 'true');
  await expect(cards.nth(0)).toContainText('Pubblicazione non ancora disponibile');
  await expect(cards.filter({hasText: 'Roma · prova'})).toContainText('3 segnalazioni aperte');
  await expect(cards.filter({hasText: 'Lazio · prova'})).not.toContainText('segnalazion');
  await expect(cards.filter({hasText: 'Archivio vecchio'})).toHaveAttribute('href', '/community/preparazioni/p-old');
  await overview.locator('[data-context-filter]').fill('lazio');
  await expect(cards.filter({visible: true})).toHaveText([/Lazio · prova/]);
  await expect(overview.locator('.context-group').filter({has: page.getByRole('heading', {name: 'Cataloghi', exact: true})})).toBeHidden();
  await overview.locator('[data-context-filter]').fill('nessuno');
  await expect(overview.locator('[data-context-none]')).toBeVisible();
});

test('context pages share the heading of their preparation', async ({page}) => {
  await page.goto('/community/consulta?preparation=p-1');
  const title = page.locator('[data-context-title]');
  await expect(title.getByRole('heading', {level: 1})).toHaveText('Roma · prova');
  await expect(title).toContainText('In lavorazione');
  await expect(title.locator('[data-context-meta]')).toHaveText('3 schede · 2 proposte attive');
  await expect(page.locator('#community-navigation nav[aria-label="Generale"] a')).toHaveText(['Home', 'Segnala un servizio', 'Tutte le fonti']);
});

test('mobile focus, escape, transient close and viewport preferences', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/community');
  const panel = page.locator('#community-navigation');
  const toggle = page.locator('[data-nav-toggle]');
  await expect(toggle).toHaveAttribute('aria-label', 'Apri navigazione');
  await expect(panel).not.toBeVisible();
  await toggle.click();
  await expect(panel).toHaveAttribute('role', 'dialog');
  await expect(panel.locator('[data-nav-close]')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(panel.locator('.map-return')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.locator('[data-nav-close]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).not.toBeVisible();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await page.getByRole('link', {name: 'Preparazioni', exact: true}).click();
  await expect(panel).not.toBeVisible();
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('egi.community.navigation.v1'))).mobile).toBe(true);
  await page.setViewportSize({width: 1280, height: 900});
  await expect(panel).toBeVisible();
  await toggle.click();
  await page.setViewportSize({width: 390, height: 844});
  await expect(panel).toBeVisible();
  await page.setViewportSize({width: 1280, height: 900});
  await expect(panel).not.toBeVisible();
});

test('denied storage still allows visible navigation', async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {get() {throw new DOMException('Denied', 'SecurityError');}});
  });
  await page.goto('/community');
  const toggle = page.locator('[data-nav-toggle]');
  await toggle.click();
  await expect(page.locator('#community-navigation')).not.toBeVisible();
  await toggle.click();
  await expect(page.locator('#community-navigation')).toBeVisible();
});

for (const width of [320, 390, 768, 1280]) {
  test(`shell and map identity at ${width}px`, async ({page}, testInfo) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/community');
    await page.screenshot({path: testInfo.outputPath(`community-${width}.png`), fullPage: true});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.goto('/map');
    const caption = page.locator('.map-brand-caption');
    await expect(caption).toContainText('map');
    await expect(caption).toContainText('v0.2.0');
    await page.evaluate(() => document.fonts.ready);
    expect(await caption.evaluate(node => getComputedStyle(node).fontWeight)).toBe('700');
    const box = await caption.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await page.screenshot({path: testInfo.outputPath(`map-${width}.png`)});
  });
}

async function catalogue(page) {
  await page.goto('/__fixtures/catalogue');
  await page.evaluate(async () => {
    const {createCataloguePresentation} = await import('/static/js/features/community/catalogue-presentation.js');
    window.fixtureSelection = [];
    window.fixtureActions = [];
    window.fixtureCatalogue = createCataloguePresentation({
      onSelect: key => window.fixtureSelection.push(key),
      onAction: action => window.fixtureActions.push(action.code),
    });
    window.fixtureEnvelope = {schema_version: 1,
      library_only_entries: [{title: 'Helpinet archiviata'}],
      items: [
        {context_key: 'trial-opaque', label: 'Roma', mode: 'trial', preparation_id: 'p-roma', catalogue_revision: 'r1', available: true},
        {context_key: 'public-opaque', label: 'Tutte le preparazioni', mode: 'published', catalogue_revision: 'r1', available: true},
      ]};
    window.fixtureCatalogue.contexts(window.fixtureEnvelope, 'trial-opaque');
    window.fixtureCatalogue.state({context_key: 'trial-opaque', catalogue_revision: 'r1',
      result_counts: {services_total: 1785, services_filtered: 10, services_with_point: 8,
        services_without_point: 2, markers: 6, active_proposals: 4, services_with_active_proposals: 3},
      removed_filters: [{code: 'previous-term', label: 'Prestazione precedente', reason: 'unsupported_target', reason_label: 'Non disponibile nel catalogo di destinazione <server>'}]});
  });
  await page.getByRole('button', {name: 'Filtri', exact: true}).click();
}

test('one native catalog selector presents scoped counts and library-only archives', async ({page}) => {
  await catalogue(page);
  await expect(page.locator('#local-catalogue')).toHaveCount(1);
  await expect(page.locator('#local-catalogue')).toBeVisible();
  await expect(page.locator('#local-catalogue option')).toHaveCount(2);
  await expect(page.locator('#catalogue-library-only')).toContainText('Altre preparazioni');
  await expect(page.locator('#catalogue-filter-counts')).toContainText('4 proposte aperte · 3 servizi con proposte');
  await expect(page.locator('#catalogue-removed-filters')).toContainText('Prestazione precedente — Non disponibile nel catalogo di destinazione <server>');
  await expect(page.locator('#catalogue-removed-filters server')).toHaveCount(0);
  await expect(page.locator('#local-catalogue-summary')).toContainText('Filtri rimossi');
  await expect(page.locator('#local-catalogue-summary')).not.toContainText('1785 servizi totali');
  await page.locator('#local-catalogue').selectOption('public-opaque');
  expect(await page.evaluate(() => window.fixtureSelection)).toEqual(['public-opaque']);
  await expect(page.locator('#local-catalogue-summary')).toHaveAttribute('data-state', 'loading');
  await expect(page.locator('#catalogue-filter-counts')).toBeEmpty();
  // The provider decides navigation; this renderer makes no HTTP request or editorial change.
  await expect(page).toHaveURL(/__fixtures\/catalogue/);
});

test('revision conflicts clear counts and expose an explicit provider reload action', async ({page}) => {
  await catalogue(page);
  await page.evaluate(() => window.fixtureCatalogue.state({context_key: 'trial-opaque', catalogue_revision: 'r2', result_counts: {services_total: 999}}));
  await expect(page.locator('#catalogue-problem')).toContainText('Il catalogo è cambiato');
  await expect(page.locator('#catalogue-filter-counts')).toBeEmpty();
  await expect(page.locator('#local-catalogue-summary')).not.toContainText('1785');
  await page.evaluate(() => window.fixtureCatalogue.error('catalogue_changed', [{code: 'reload_context', label: 'Ricarica contesto'}]));
  await page.locator('#catalogue-actions').getByRole('button', {name: 'Ricarica contesto'}).click();
  expect(await page.evaluate(() => window.fixtureActions)).toEqual(['reload_context']);
  await page.evaluate(() => window.fixtureCatalogue.contexts(window.fixtureEnvelope, 'unknown'));
  await expect(page.locator('#catalogue-problem')).toContainText('Contesto non valido');
  await page.evaluate(() => window.fixtureCatalogue.contexts({schema_version: 1,
    items: [window.fixtureEnvelope.items[0], window.fixtureEnvelope.items[0]]}, 'trial-opaque'));
  await expect(page.locator('#local-catalogue option')).toHaveCount(0);
  expect(await page.evaluate(() => window.fixtureSelection)).toEqual([]);
});

test('new navigation and map identity remain usable at the existing 200 percent text setting', async ({page}, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('egi-text-zoom', '200'));
  await page.setViewportSize({width: 320, height: 900});
  await page.goto('/community');
  const toggle = page.locator('[data-nav-toggle]');
  await toggle.click();
  await expect(page.locator('#community-navigation')).toBeVisible();
  expect(await page.locator('#community-navigation').evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(28);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const items = await page.locator('#community-navigation nav:first-of-type > *').evaluateAll(nodes => nodes.map(node => {
    const r = node.getBoundingClientRect();return {top: r.top, bottom: r.bottom};
  }));
  for (let i = 1; i < items.length; i++) expect(items[i].top).toBeGreaterThanOrEqual(items[i - 1].bottom);
  await page.screenshot({path: testInfo.outputPath('community-320-text200.png')});
  await page.goto('/map');
  await expect(page.locator('.map-brand-caption')).toContainText('map');
  await page.locator('.map-brand-caption small').evaluate(node => {node.textContent = 'v0.2.0.dev0+g123456789abc.dirty · sviluppo';});
  const caption = await page.locator('.map-brand-caption').boundingBox();
  expect(caption.x).toBeGreaterThanOrEqual(0);
  expect(caption.x + caption.width).toBeLessThanOrEqual(320);
  await expect(page.getByRole('button', {name: 'Filtri', exact: true})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('map-320-text200.png')});
});

test('record synthetic shell render costs independently from provider latency', async ({page}, testInfo) => {
  await page.goto('/community');
  const samples = await page.evaluate(async () => {
    const toggle = document.querySelector('[data-nav-toggle]');
    const values = [];
    for (let i = 0; i < 21; i++) {
      const start = performance.now();
      toggle.click();
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (i) values.push(performance.now() - start);
    }
    return values.sort((a, b) => a - b);
  });
  await testInfo.attach('shell-costs.json', {body: JSON.stringify({
    scope: 'synthetic shell only; no provider/database', samples,
    median_ms: samples[Math.floor(samples.length / 2)], p95_ms: samples[Math.ceil(samples.length * .95) - 1],
  }, null, 2), contentType: 'application/json'});
  expect(samples).toHaveLength(20);
});

test('moderation lists what to evaluate grouped by service, entity or place', async ({page}) => {
  const opened = [];
  await page.exposeFunction('recordOpen', id => opened.push(id));
  await page.addInitScript(() => document.addEventListener('egi:open-service', e => window.recordOpen(e.detail.id)));
  await page.goto('/community/catalogo?vista=coda');
  // The fixture mounts no catalogue, so app.js never reveals the desk nor enables the view switch.
  await page.evaluate(() => {
    document.getElementById('moderation').hidden = false;
    document.querySelectorAll('#kinds [data-kind]').forEach(button => { button.disabled = false; });
  });
  const queue = page.locator('[data-moderation-queue]');
  await expect(queue).toBeVisible();
  await expect(page.locator('#moderation > section.catalogue')).toBeHidden();
  await expect(queue.locator('[data-mq-total]')).toHaveText('2 da valutare');
  await expect(queue.locator('.mq-group-head strong')).toHaveText(['Ascolto', 'Mensa serale']);
  await page.locator('#kinds [data-kind="organization"]').click();
  await expect(page.locator('#moderation')).toBeVisible();
  await expect(queue.locator('.mq-group-head strong')).toHaveText(["Comunità di Sant'Egidio"]);
  await expect(queue.locator('.mq-service')).toHaveText(['Ascolto', 'Mensa serale']);
  await page.locator('#kinds [data-kind="address"]').click();
  await expect(queue.locator('.mq-group-head strong')).toHaveText(['Centro Due', 'Centro Uno']);
  await queue.locator('[data-mq-kind="agent"]').click();
  await expect(queue.locator('.mq-group')).toHaveCount(1);
  await queue.locator('[data-mq-kind="all"]').click();
  await queue.getByRole('button', {name: /Chiuso il lunedì/}).click();
  await expect(queue.locator('[aria-current="true"]')).toContainText('Chiuso il lunedì');
  await expect.poll(() => opened).toEqual(['s-2']);
  const banner = page.locator('[data-mq-banner]');
  await expect(banner).toContainText('Chiuso il lunedì da novembre.');
  await expect(banner.getByRole('link', {name: 'Gestisci segnalazione'})).toHaveAttribute('href', '/community/preparazioni/p-1/segnalazioni/r-1');
  await queue.locator('[data-mq-search]').fill('mensa');
  await expect(queue.locator('.mq-group-head strong')).toHaveText(['Centro Uno']);
  await queue.getByRole('button', {name: 'Catalogo e filtri avanzati'}).click();
  await expect(queue).toBeHidden();
  await expect(page.locator('#moderation > section.catalogue')).toBeVisible();
  await page.getByRole('button', {name: '← Segnalazioni da valutare'}).click();
  await expect(queue).toBeVisible();
});

for (const route of ['/community/catalogo', '/community/foglio']) {
  test(`shared navigation remains independent of the page shell at ${route}`, async ({page}) => {
    await page.goto(route);
    await expect(page.locator('#community-navigation')).toBeVisible();
    await page.locator('[data-nav-toggle]').click();
    await expect(page.locator('#community-navigation')).not.toBeVisible();
    await page.locator('[data-nav-toggle]').click();
    await expect(page.locator('#community-navigation')).toBeVisible();
    const panel = await page.locator('#community-navigation').boundingBox();
    const toolbar = await page.locator('.egi-workspace-toolbar').boundingBox();
    expect(toolbar.x).toBeGreaterThanOrEqual(-1);
    expect(toolbar.x).toBeLessThanOrEqual(1);
    expect(panel.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height - 1);
    await page.setViewportSize({width: 390, height: 844});
    await page.locator('[data-nav-toggle]').click();
    await expect(page.locator('#community-navigation')).toHaveAttribute('aria-modal', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-nav-toggle]')).toBeFocused();
  });
}

test('public and trial geographic warnings retain separate places on mobile', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/__fixtures/catalogue');
  await page.evaluate(async () => {
    const {createPresentation} = await import('/static/js/features/services/presentation.js');
    const presentation = createPresentation({snapshot: () => ({categories: []}), context: {}, translate: (key, values, fallback) => fallback || key});
    const region = document.createElement('main'); region.id = 'geography-proof';
    region.style.cssText = 'position:fixed;inset:0;background:white;z-index:20000;padding:16px;overflow:auto';
    const geography = {state: 'accepted_approximate', valid: true, banner: 'app. sulla via', directions: 'Ingresso dal cancello laterale', latitude: 41.9, longitude: 12.5};
    const raw = {data_status: 'canonical_public', geography: null, places: [
      {name: 'Sede sulla via', geography},
      {name: 'Sede senza punto', geography: {state: 'missing', valid: false, latitude: null, longitude: null}},
    ]};
    const poi = {id: 'public', title: 'Servizio con due sedi', raw, latitude: null, longitude: null};
    region.innerHTML = presentation.renderServiceHeader(poi) + presentation.serviceButton(poi);
    document.body.append(region);
  });
  const proof = page.locator('#geography-proof');
  await expect(proof.getByText('app. sulla via', {exact: false}).first()).toBeVisible();
  await expect(proof.getByRole('heading', {name: 'Sede senza punto', exact: true})).toBeVisible();
  await expect(proof.getByText('Ingresso dal cancello laterale', {exact: true})).toBeVisible();
  await expect(proof.getByText('Posizione non disponibile', {exact: false}).first()).toBeVisible();
  await expect(proof.locator('[data-walk-in-app]')).toHaveCount(0);
  expect(await proof.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({path: '.local/egi_lane_c/geography-mobile.png'});
});


test('map caption fits a complete development identity at narrow widths', async ({page}) => {
  await page.goto('/__fixtures/catalogue');
  for (const width of [320, 390, 470, 768]) {
    await page.setViewportSize({width, height: 844});
    await page.locator('.map-brand-caption small').evaluate(element => {element.textContent = 'v0.2.0.dev0+g123456789abc.dirty · sviluppo';});
    const geometry = await page.locator('.map-topbar').evaluate(element => {
      const brand = element.querySelector('.map-wordmark').getBoundingClientRect();
      const frame = element.getBoundingClientRect();
      return {left: brand.left, right: brand.right, bottom: brand.bottom, frameBottom: frame.bottom,
        contentsHeight: brand.height, overflow: element.scrollWidth > element.clientWidth, height: frame.height};
    });
    expect(geometry.left).toBeGreaterThanOrEqual(0);
    expect(geometry.right).toBeLessThanOrEqual(width);
    expect(geometry.bottom).toBeLessThanOrEqual(geometry.frameBottom);
    expect(geometry.overflow).toBe(false);
    expect(geometry.height).toBeLessThanOrEqual(geometry.contentsHeight + 24);
  }
});

test('synthetic selector distinguishes a single preparation and an empty published context', async ({page}) => {
  await catalogue(page);
  await page.evaluate(() => {
    window.fixtureEnvelope.items.push({context_key: 'trial-single', label: 'Singola preparazione sintetica',
      mode: 'trial', preparation_id: 'p-single', catalogue_revision: 'single-r1', available: true});
    window.fixtureCatalogue.contexts(window.fixtureEnvelope, 'trial-single');
    window.fixtureCatalogue.state({context_key: 'trial-single', catalogue_revision: 'single-r1',
      result_counts: {services_total: 3, services_filtered: 3, services_with_point: 2, services_without_point: 1, markers: 1}});
  });
  await expect(page.locator('#local-catalogue option')).toHaveCount(3);
  await expect(page.locator('#local-catalogue-summary')).toContainText('Singola preparazione sintetica');
  await expect(page.locator('#catalogue-filter-counts')).toContainText('2 con punto · 1 senza punto · 1 marker');
  await page.locator('#local-catalogue').selectOption('public-opaque');
  expect(await page.evaluate(() => window.fixtureSelection)).toEqual(['public-opaque']);
  await page.evaluate(() => {
    window.fixtureCatalogue.contexts(window.fixtureEnvelope, 'public-opaque');
    window.fixtureCatalogue.state({context_key: 'public-opaque', catalogue_revision: 'r1', result_counts: {
      services_total: 0, services_filtered: 0, services_with_point: 0, services_without_point: 0, markers: 0}});
  });
  await expect(page.locator('#local-catalogue-summary')).toContainText('Catalogo pubblicato');
  await expect(page.locator('#local-catalogue-summary')).toContainText('0 servizi totali · 0 risultati · 0 con punto · 0 senza punto · 0 marker');
  await expect(page.locator('#local-catalogue-summary')).not.toContainText('1785');
  await expect(page.locator('#local-catalogue-summary')).not.toContainText('Singola preparazione');
});

test('synthetic local card keeps the claim placeholder separate from Community and public reporting', async ({page}) => {
  await page.goto('/__fixtures/catalogue');
  await page.evaluate(async () => {
    const {createPresentation} = await import('/static/js/features/services/presentation.js');
    const model = createPresentation({snapshot: () => ({categories: [], lang: 'it'}),
      context: {localCatalogue: {enabled: true, mode: 'trial'}}, translate: (key, values, fallback) => fallback || key});
    const region = document.createElement('section'); region.id = 'handoff-proof';
    region.style.cssText = 'position:fixed;inset:100px 16px auto;z-index:20000;background:white;padding:16px';
    region.innerHTML = model.renderServiceEnd({id: 'never-use-this-public-target', raw: {actions: [{key: 'open_community',
      available: true, label: 'Apri in Community', href: '/community/preparazioni/p-authorized?item=i-authorized&catalogue=trial%2Fp-authorized'}]}});
    document.body.append(region);
  });
  await expect(page.locator('#handoff-proof').getByRole('link', {name: 'Apri in Community', exact: true})).toHaveCount(0);
  await expect(page.locator('#handoff-proof .claim-service')).toBeDisabled();
  await expect(page.locator('#handoff-proof .claim-service')).toContainText('In arrivo');
  await expect(page.locator('#handoff-proof').getByRole('link', {name: /Segnala/})).toHaveCount(0);
});

test('synthetic live trial details retain structured service information without evidence controls', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/__fixtures/catalogue');
  await page.evaluate(async () => {
    const {createPresentation} = await import('/static/js/features/services/presentation.js');
    const model = createPresentation({snapshot: () => ({categories: [], lang: 'it'}), context: {localCatalogue: {enabled: true, mode: 'trial'}}, translate: (key, values, fallback) => fallback || key});
    const poi = {raw: {data_status: 'egi_live_trial', catalogue_details: {description: 'Ambito da chiarire (scheda condivisa): Descrizione strutturata di prova',
      prestations: [{category: 'food', label: 'Pasti'}], conditions: [{type:'booking',scope:'unknown',text:'Ambito da chiarire · Ambito da chiarire (scheda condivisa): Centro di ascolto'}, {type: 'audience', text: 'Adulti'}], costs: [{state: 'free'}],
      contacts: [{channel: 'phone', value: '+3906123', display: '06 123'}],
      schedules: [{scope: 'delivery', intervals: [{weekday: 1, start: '09:00', end: '10:00'}]}]}}};
    const region = document.createElement('main'); region.id = 'trial-detail-proof';
    region.style.cssText = 'position:fixed;inset:0;background:white;z-index:20000;padding:16px;overflow:auto';
    const content = document.querySelector('#detail-content');
    content.innerHTML = model.renderInfoSection(poi) + model.renderHoursSection(poi) + model.renderContactsSection(poi);
    region.append(content);
    document.body.append(region);
  });
  const proof = page.locator('#trial-detail-proof');
  await expect(proof).toContainText('Descrizione strutturata di prova');
  await expect(proof).toContainText('Pasti'); await expect(proof).toContainText('Adulti');
  await expect(proof).toContainText('Gratuito'); await expect(proof).toContainText('09:00–10:00');
  await expect(proof.locator('a[href="tel:+3906123"]')).toBeVisible();
  await expect(proof.locator('[data-r2-evidence]')).toHaveCount(0);
  await expect(proof.getByRole('heading',{name:'Costi',exact:true})).toHaveCount(1);
  const hierarchy = await proof.locator('#sec-info').evaluate(section => {
    const size = node => parseFloat(getComputedStyle(node).fontSize);
    return {section:size(section.querySelector('h3')),subtitle:size(section.querySelector('h4')),body:size(section.querySelector('.source-hours-text')),costs:section.querySelector('h4').tagName};
  });
  expect(hierarchy.section).toBeGreaterThan(hierarchy.subtitle);expect(hierarchy.subtitle).toBeGreaterThan(hierarchy.body);
  expect(await proof.locator('.trial-scope-warning').evaluateAll(nodes=>nodes.every(node=>!node.closest('p,span.r2-prestation')))).toBe(true);
  await expect(proof.locator('#sec-info > p:empty')).toHaveCount(0);
  const warning=proof.locator('.trial-scope-warning').first();
  await expect(warning.locator('summary')).toHaveAttribute('aria-label','Ambito da chiarire');
  await expect(warning.locator('summary')).toHaveText('!');
  await expect(proof.locator('.r2-facts li').first()).toContainText('Centro di ascolto');
  await expect(proof.locator('.r2-facts li').first()).not.toContainText('scheda condivisa');
  await warning.locator('summary').focus();await page.keyboard.press('Enter');
  await expect(warning).toHaveAttribute('open','');await expect(warning.locator('.trial-scope-popup')).toBeVisible();
  await page.keyboard.press('Enter');await expect(warning).not.toHaveAttribute('open','');
  expect(await proof.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('desktop Filters remains clickable above the map marker pane', async ({page}) => {
  await page.goto('/map');
  await page.evaluate(() => {
    const button = document.querySelector('[data-sheet="filters"]');
    const box = button.getBoundingClientRect();
    const marker = document.createElement('div');
    marker.dataset.fixtureMarkerPane = 'true';
    marker.style.cssText = `position:fixed;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;z-index:600;background:#999`;
    document.querySelector('#map').append(marker);
  });
  await page.getByRole('button', {name:'Filtri', exact:true}).click({timeout:2000});
  await expect(page.locator('#sheet-filters')).toHaveClass(/shown/);
});

test('both pin wrappers retain counts and names without a visual question mark', async ({page}) => {
  await page.goto('/map');
  await page.evaluate(async () => {
    const {pinHtml} = await import('/static/js/features/map/pins.js');
    const {createPlaceMarker} = await import('/static/js/features/map/place-markers.js');
    const region = document.createElement('div'); region.id = 'pin-separation-proof';
    region.style.cssText = 'position:fixed;inset:150px 100px auto;z-index:20000;background:white;padding:40px;display:flex;gap:100px';
    const html = pinHtml({group_count:5,raw:{geography:{state:'to_verify'}},site_categories:[{label:'Cibo',color:'#b65a1b'}]},()=>({}));
    for(const engine of ['place-leaflet','map3d-marker']) {const wrapper=document.createElement('div');wrapper.className=engine;const marker=createPlaceMarker({onExpand(){},onChoose(){}});marker.update({html,label:'Via Napoli 58: 5 servizi · Posizione da verificare',name:'Via Napoli 58',compactName:'Via Napoli 58',serviceCount:5});wrapper.append(marker.el);region.append(wrapper);document.body.append(region);marker.measure();marker.name.hidden=false;}
  });
  for (const wrapper of ['.place-leaflet','.map3d-marker']) {
    const marker = page.locator('#pin-separation-proof '+wrapper);
    await expect(marker.locator('.site-total')).toHaveText('5');
    await expect(marker.locator('.geography-marker-hint')).toHaveCount(0);
    await expect(marker.locator('.place-target')).toHaveAttribute('aria-label',/Posizione da verificare/);
    await expect(marker.locator('.place-name')).toHaveText('Via Napoli 58');
    await expect(marker).not.toContainText('?');
  }
});

test('Community retains its cost proposal slot and literal evidence', async ({page}) => {
  await page.goto('/map');
  await page.evaluate(async () => {
    const {r2Info,bindR2Evidence}=await import('/static/js/features/services/r2-card.js');
    const literal='Ambito da chiarire (scheda condivisa): Centro di ascolto originale';
    const raw={data_status:'egi_canonical_provisional',r2_detail:{conditions:[{type:'booking',scope:'unknown',text:literal,evidence:[{id:'condition',text:literal,source:'Fonte conservata'}]}],costs:[{state:'free',evidence:[{id:'cost',text:'Gratuito originale',source:'Fonte conservata'}]}]}};
    const region=document.createElement('main');region.id='community-cost-proof';region.style.cssText='position:fixed;inset:30px;background:white;z-index:20000;padding:16px;overflow:auto';region.innerHTML=r2Info(raw);document.body.append(region);
    // Same anchor contract consumed by Community app.js when inserting a cost proposal.
    const slot=[...region.querySelectorAll('p')].filter(p=>p.querySelector('strong')?.textContent==='Costi:').at(-1);
    if(!slot)throw Error('Community cost proposal slot missing');slot.dataset.proposalSlotVerified='true';
    bindR2Evidence(region,raw,new AbortController().signal);
  });
  const proof=page.locator('#community-cost-proof');
  await expect(proof.locator('[data-proposal-slot-verified]')).toContainText('Costi: Gratuito');
  await expect(proof.locator('.trial-scope-warning')).toHaveCount(0);
  await proof.locator('[data-r2-evidence="condition:0"]').click();
  await expect(page.getByRole('dialog')).toContainText('Ambito da chiarire (scheda condivisa): Centro di ascolto originale');
  await page.keyboard.press('Escape');
  await expect(proof.locator('[data-r2-evidence="condition:0"]')).toBeFocused();
});

test('trial reporting displays only the private server descriptor without submitting', async ({page}) => {
  const mutations=[];page.on('request',request=>{if(request.method()!=='GET')mutations.push(request.method());});
  await page.goto('/map');
  await page.evaluate(async()=>{
    const {createPresentation}=await import('/static/js/features/services/presentation.js');
    const model=createPresentation({snapshot:()=>({categories:[],lang:'it'}),context:{localCatalogue:{enabled:true,mode:'trial'}},translate:(key,values,fallback)=>fallback||key});
    const region=document.createElement('main');region.id='trial-error-proof';region.style.cssText='position:fixed;inset:100px 16px auto;z-index:20000;background:white;padding:16px';
    region.innerHTML=model.renderServiceEnd({id:'never-public',raw:{data_status:'egi_live_trial',actions:[
      {key:'open_community',available:true,label:'Apri in Community',href:'/community/preparazioni/p?item=i&catalogue=trial%2Fp'},
      {key:'report_error',available:true,label:'Segnala un errore',href:'/community/preparazioni/p/segnalazioni/nuova?item=i&version=v-viewed&catalogue=trial%2Fp'}]}});document.body.append(region);
  });
  const proof=page.locator('#trial-error-proof');await expect(proof.locator('a.open-community')).toHaveCount(0);await expect(proof.locator('.claim-service')).toBeDisabled();
  await expect(proof.getByRole('button',{name:'Segnala un errore',exact:true})).toHaveAttribute('aria-haspopup','dialog');
  await expect(proof.locator('a[href*="/contribuisci"]')).toHaveCount(0);expect(mutations).toEqual([]);
});

test('disabled local layers show an honest final state and named disabled controls', async ({page}) => {
  const requests=[];page.on('request',request=>{if(/\/api\/preview\/(?:transport|cycleways)/.test(request.url()))requests.push(request.url());});
  await page.goto('/__fixtures/catalogue?layers=off');
  expect(await page.evaluate(()=>window.EGI_MAP_CONTEXT.localLayers)).toBe(false);
  await page.locator('[data-sheet="layers"]').click();
  await expect(page.locator('#transport-toggle')).toBeDisabled();
  for(const [mode,label]of [['bus','Autobus'],['tram','Tram'],['metro','Metro'],['rail','Treni']]){
    await expect(page.locator('#transport-'+mode)).toBeDisabled();await expect(page.locator('[data-transport-legend="'+mode+'"]').first()).toHaveText(label);
  }
  await expect(page.locator('#transport-status')).toContainText('non disponibili');
  await expect(page.locator('#transport-status')).not.toContainText('Verifica');
  await expect(page.locator('#cycle-toggle')).toBeDisabled();await expect(page.locator('#cycle-status')).toBeVisible();
  await expect(page.locator('#cycle-status')).toContainText('non disponibili');expect(requests).toEqual([]);
});

test('enabled local layers keep native controls available', async ({page}) => {
  await page.goto('/__fixtures/catalogue?layers=on');
  expect(await page.evaluate(()=>window.EGI_MAP_CONTEXT.localLayers)).toBe(true);
  await page.locator('[data-sheet="layers"]').click();
  await expect(page.locator('#transport-toggle')).toBeEnabled();await expect(page.locator('#cycle-toggle')).toBeEnabled();
  for(const mode of ['bus','tram','metro','rail'])await expect(page.locator('#transport-'+mode)).toBeEnabled();
});

/** Exercise the shared production component without a database or editorial writer. */
async function mountSites(page, selectedId = null) {
  await page.goto('/community');
  await page.evaluate(async selected => {
    const {createSiteSelector} = await import('/static/js/features/community/site-selector.js');
    document.body.innerHTML = '<main style="max-width:560px;margin:12px"><h1>Sedi del servizio</h1><div id="sites-fixture"></div></main>';
    window.siteChoices = [];
    window.siteGuard = 'accept';
    window.siteState = {sites: [
      {id: 'school', label: 'Scuola · Via Giolitti 241/g', address: 'Via Giolitti 241/g', geography: {state: 'missing'}},
      {id: 'shared', label: 'Sede condivisa · Via Giolitti 241', address: 'Via Giolitti 241', geography: {state: 'accepted_approximate', valid: true, banner: 'app. sulla via'}},
    ], selectedId: selected};
    window.siteComponent = createSiteSelector({host: document.getElementById('sites-fixture'), onSelect: async id => {
      window.siteChoices.push(id);
      if (window.siteGuard === 'reject') return false;
      if (window.siteGuard === 'error') throw Error('Synthetic guarded failure');
      if (window.siteGuard === 'pending') await new Promise(resolve => {window.releaseSiteGuard = resolve;});
      window.siteState = {...window.siteState, selectedId: id};
      window.siteComponent.update(window.siteState);
      return true;
    }});
    window.siteComponent.update(window.siteState);
  }, selectedId);
  await page.addStyleTag({url: '/static/css/components/site-selector.css'});
}

test('site choice is explicit, guarded and keeps only the chosen geography', async ({page}) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await mountSites(page);
  const select = page.getByLabel('Sede del servizio', {exact: true});
  await expect(select).toHaveValue('');
  await expect(page.getByRole('status')).toContainText('Scegli una sede');
  await select.focus(); await page.keyboard.press('s'); await page.keyboard.press('Tab');
  await expect(select).toHaveValue('school');
  await expect(page.locator('[data-site-summary]')).toContainText('Posizione non disponibile');
  await expect(page.locator('[data-site-summary]')).not.toContainText('app. sulla via');
  await page.evaluate(() => {window.siteGuard = 'reject';});
  await select.selectOption('shared');
  await expect(select).toHaveValue('school'); await expect(select).toBeFocused();
  await page.evaluate(() => {window.siteGuard = 'error';});
  await select.selectOption('shared');
  await expect(select).toHaveValue('school'); await expect(select).toBeFocused();
  await expect(page.getByRole('status')).toContainText('Impossibile cambiare sede');
  await page.evaluate(() => {window.siteGuard = 'accept';});
  await select.selectOption('shared');
  await expect(select).toHaveValue('shared');
  await expect(page.locator('[data-site-summary]')).toContainText('app. sulla via');
  await expect(page.locator('[data-site-summary]')).not.toContainText('Posizione non disponibile');
  expect(errors).toEqual([]);
});

test('site selection invalidation and pending guard never choose the first site', async ({page}) => {
  await mountSites(page, 'shared');
  const select = page.getByLabel('Sede del servizio', {exact: true});
  await page.evaluate(() => {window.siteGuard = 'pending';});
  await select.selectOption('school');
  await expect(select).toBeDisabled();
  await expect(page.locator('#sites-fixture')).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => {window.releaseSiteGuard();});
  await expect(select).toHaveValue('school'); await expect(select).toBeEnabled();
  await expect(page.locator('#sites-fixture')).not.toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => {window.siteState = {...window.siteState, sites: window.siteState.sites.filter(site => site.id !== 'school')}; window.siteComponent.update(window.siteState);});
  await expect(select).toHaveValue('');
  await expect(page.getByRole('status')).toContainText('non è più disponibile');
  await page.evaluate(() => {window.siteComponent.update({sites: []});});
  await expect(select).toBeDisabled(); await expect(page.getByRole('status')).toContainText('Nessuna sede associata');
});

test('site selector remains readable at 320 pixels and enlarged text', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  await mountSites(page, 'shared');
  await page.addStyleTag({content: 'body {font: 200% sans-serif}'});
  const select = page.getByLabel('Sede del servizio', {exact: true});
  await expect(select).toBeVisible(); await select.focus(); await expect(select).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path: '.local/egi_lane_c/results/site-selector-320.png', fullPage: true});
});

test('specific site hours and offerings coexist with preserved common facts', async ({page}) => {
  await mountSites(page, 'shared');
  await page.evaluate(async () => {
    const {renderSiteFacts} = await import('/static/js/features/community/site-facts.js');
    const common = {prestations: [{label: 'Pasti comuni'}], schedules: [{scope: 'delivery', intervals: [{weekday: 1, start: '09:00', end: '10:00'}]}], contacts: [], conditions: [], costs: []};
    const host = document.createElement('div'); host.id = 'site-facts-fixture'; document.querySelector('main').append(host);
    host.innerHTML = renderSiteFacts({common, site: {binding_id: 'school', label: 'Scuola · Via Giolitti 241/g', inherited_keys: ['conditions', 'costs'], effective: {
      prestations: [{label: 'Lezione della scuola'}], schedules: [{scope: 'delivery', intervals: [{weekday: 2, start: '15:00', end: '17:00'}]}], contacts: [], conditions: [], costs: []}}});
  });
  const host = page.locator('#site-facts-fixture');
  await expect(host.getByText('Lezione della scuola', {exact: true})).toBeVisible();
  await expect(host.locator('#sec-selected-site-orari')).toContainText('15:00–17:00');
  await expect(host.locator('#sec-selected-site-orari')).not.toContainText('09:00');
  await host.getByText('Valori comuni del servizio', {exact: true}).click();
  await expect(host.getByText('Pasti comuni', {exact: true})).toBeVisible();
  await expect(host.locator('#sec-selected-site-common-orari')).toContainText('09:00–10:00');
  expect(await host.evaluate(root => {const ids = [...root.querySelectorAll('[id]')].map(node => node.id); return new Set(ids).size === ids.length;})).toBe(true);
});

test('history comparison and multiple field origins remain distinct on narrow screens', async ({page}) => {
  await page.setViewportSize({width: 320, height: 900});
  await page.goto('/community');
  await page.evaluate(async () => {
    const m = await import('/static/js/features/community/version-history.js');
    const changes = [{label: 'Orari', siteLabel: 'Scuola', before: {present: false}, after: {present: true, text: 'Mar 15–17'}},
      {label: 'Prestazioni', siteLabel: 'Sede condivisa', before: {present: true, text: 'Pasti'}, after: {present: false}}];
    const choices = {fields: [{key: 'hours-school', label: 'Orari', siteLabel: 'Scuola', choices: [{versionId: 'v1', label: 'Versione 1', available: true}]},
      {key: 'offers-shared', label: 'Prestazioni', siteLabel: 'Sede condivisa', choices: [{versionId: 'v2', label: 'Versione 2', available: true}]}]};
    document.body.innerHTML = '<main style="margin:12px;max-width:560px">' + m.versionHistoryMarkup({versions: [{id: 'v3', label: 'Versione 3', current: true}], total: 3, hasMore: true}) +
      m.versionComparisonMarkup({changes}) + m.recoveryChoicesMarkup(choices) + m.recoveryPreviewMarkup({changes, valid: false, dependencies: ['La geografia richiede nuova verifica']}) + '</main>';
  });
  await page.addStyleTag({url: '/static/css/components/version-history.css'});
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('v1');
  await page.getByLabel('Prestazioni · Sede condivisa', {exact: true}).selectOption('v2');
  await expect(page.getByLabel('Orari · Scuola', {exact: true})).toHaveValue('v1');
  await expect(page.getByLabel('Prestazioni · Sede condivisa', {exact: true})).toHaveValue('v2');
  await expect(page.getByRole('button', {name: 'Conferma e crea una nuova versione', exact: true})).toBeDisabled();
  await expect(page.getByText('Aggiunta', {exact: true}).first()).toBeVisible();
  await expect(page.getByText('Rimozione', {exact: true}).first()).toBeVisible();
  await expect(page.getByText('La geografia richiede nuova verifica', {exact: true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path: '.local/egi_lane_c/results/version-history-320.png', fullPage: true});
});

for(const width of [1366,320]){
 test('unchanged recovery uses the explicit provider message without authorizing confirmation '+width,async({page},info)=>{
  await page.setViewportSize({width,height:900});await page.goto('/community');
  await page.evaluate(async()=>{
   const {recoveryPreviewMarkup}=await import('/static/js/features/community/version-history.js');
   document.body.innerHTML='<main style="margin:12px;max-width:680px">'+recoveryPreviewMarkup({valid:false,changes:[],
    emptyMessage:'I valori mostrati sono invariati; il recupero può comunque creare un nuovo legame o una nuova sede, come indicato nelle dipendenze.',
    dependencies:['Verrà creata una nuova sede di lavoro per il solo legame selezionato. Altri servizi e pubblicato non saranno modificati.']})+'</main>';
  });
  await page.addStyleTag({url:'/static/css/components/version-history.css'});
  await expect(page.getByText('I valori mostrati sono invariati; il recupero può comunque creare un nuovo legame o una nuova sede, come indicato nelle dipendenze.')).toBeVisible();
  await expect(page.getByText('Nessuna differenza da mostrare.')).toHaveCount(0);
  await expect(page.locator('[data-recovery-confirm]')).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('unchanged-recovery-'+width+'.png'),fullPage:true});
 });
}

test('private report form preserves hidden states and stacks fluid controls on mobile', async ({page}) => {
  await page.setViewportSize({width: 320, height: 900});
  await page.goto('/community');
  await page.evaluate(() => {
    document.querySelector('#home').innerHTML = '<div data-private-reports-preparation><h1>Segnala un errore</h1><form id="private-report-form"><label>Descrivi l’errore<textarea name="message" required rows="6"></textarea></label><button type="submit">Invia segnalazione privata</button></form><button id="private-report-reconnect" hidden>Ricollega sessione</button><p id="private-report-status" role="status"></p><p><a href="#queue">Consulta la coda privata</a> · <a href="#preparation">Apri la preparazione</a></p></div>';
  });
  await page.addStyleTag({url: '/static/community/private-reports.css'});
  const form = page.locator('#private-report-form'), textarea = page.getByLabel('Descrivi l’errore');
  await expect(page.getByRole('button', {name: 'Ricollega sessione', includeHidden: true})).toBeHidden();
  await textarea.focus(); await expect(textarea).toBeFocused();
  const box = await textarea.boundingBox(); expect(box.width).toBeGreaterThan(200); expect(box.height).toBeGreaterThanOrEqual(160);
  expect(await textarea.evaluate(node => {const label = node.parentElement.getBoundingClientRect(), box = node.getBoundingClientRect();return box.top > label.top + 10;})).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path: '.local/egi_lane_c/results/private-report-form-320.png', fullPage: true});
  await page.evaluate(() => {document.getElementById('private-report-form').hidden = true; document.getElementById('private-report-status').textContent = 'Segnalazione ricevuta (fixture)';});
  await expect(form).toBeHidden(); await expect(page.getByRole('status')).toContainText('ricevuta');
  await page.evaluate(() => {document.getElementById('private-report-reconnect').hidden = false;});
  await expect(page.getByRole('button', {name: 'Ricollega sessione', exact: true})).toBeVisible();
});

test('shared marker clicks preserve binding associations without counting a service twice', async ({page}) => {
  await page.goto('/community');
  await page.evaluate(async () => {
    const {siteMarkers} = await import('/static/js/features/map/pins.js');
    const {createPlaceMarker} = await import('/static/js/features/map/place-markers.js');
    document.body.innerHTML = '<main><h1>Sedi sulla mappa (fixture)</h1><div id="marker-fixture" style="display:flex;gap:80px;padding:60px"></div></main>';
    const row = (id, binding) => ({id, title: id, latitude: 41.9, longitude: 12.5, address: 'Via Giolitti 241', site_id: 'shared', site_namespace: 'canonical', associations: [{item_id: id, binding_id: binding}], raw: {facility_name: 'Sede condivisa'}});
    const a = row('school', 'school-at-241'), b = row('food', 'food-at-241'), group = [a, b, a];
    const [site] = siteMarkers([a, b], {sites: {groups: () => [group], siblings: () => group}, describe: item => ({title: item.title, kind: item.title, category: {slug: 'food', label: 'Cibo'}})});
    window.markerChoices = [];
    for (const mode of ['2d', '3d']) {
      const marker = createPlaceMarker({onExpand() {}, onChoose: choice => window.markerChoices.push({mode, associations: choice.associations, items: choice.items.map(item => item.id)})});
      marker.update(site); marker.dot.setAttribute('data-fixture-mode', mode); document.getElementById('marker-fixture').append(marker.el);
    }
  });
  for (const mode of ['2d', '3d']) {
    const button = page.locator('[data-fixture-mode="' + mode + '"]');
    await expect(button).toContainText('2'); await button.click();
  }
  const chosen = await page.evaluate(() => window.markerChoices);
  expect(chosen.map(choice => choice.items.length)).toEqual([2, 2]);
  for (const choice of chosen) expect(choice.associations).toEqual([{item_id: 'school', binding_id: 'school-at-241'}, {item_id: 'food', binding_id: 'food-at-241'}]);
});

/** Callback fixtures prove the recovery interaction; B supplies the real transaction. */
async function mountRecovery(page) {
  await page.goto('/community');
  await page.evaluate(async () => {
    const {createVersionRecovery} = await import('/static/js/features/community/version-recovery.js');
    document.body.innerHTML = '<main style="margin:12px;max-width:560px"><h1>Recupero delle versioni</h1><div id="recovery-fixture"></div></main>';
    window.recoveryPreviews = []; window.recoveryConfirmations = []; window.deferPreview = false;
    window.recoveryData = {currentVersionId: 'v3', versions: [{id: 'v1', label: 'Versione 1', available: true}], fields: [
      {key: 'hours-school', label: 'Orari', siteLabel: 'Scuola', choices: [{versionId: 'v1', label: 'Versione 1', available: true}]},
      {key: 'offers-other', label: 'Prestazioni', siteLabel: 'Altra sede', choices: [{versionId: 'v2', label: 'Versione 2', available: true}]},
    ]};
    window.recoveryComponent = createVersionRecovery({host: document.getElementById('recovery-fixture'),
      onPreview: async selection => {
        window.recoveryPreviews.push(selection);
        if (window.deferPreview) await new Promise(resolve => {window.releaseRecoveryPreview = resolve;});
        return {valid: true, currentVersionId: 'v3', previewId: 'preview-1', digest: 'exact-provider-digest', expiresAt: window.previewExpiry === null ? undefined : window.previewExpiry || new Date(Date.now() + 300000).toISOString(), changes: [{label: 'Orari', before: {present: true, text: '9–12'}, after: {present: true, text: '15–17'}}], origins: [{fieldLabel: 'Orari', siteLabel: 'Scuola', versionLabel: 'Versione 1'}]};
      }, onConfirm: async receipt => {window.recoveryConfirmations.push(receipt); if (window.confirmOutcome === 'unknown') return {outcome: 'unknown', retryable: true, message: 'Esito incerto: ripeti la stessa richiesta.'}; if (window.confirmOutcome === 'refused') return {outcome: 'refused'}; if (window.confirmOutcome === 'throw') throw Error('Synthetic transport exception'); await new Promise(resolve => {window.releaseRecoveryConfirmation = resolve;});}});
    window.recoveryComponent.update(window.recoveryData);
  });
  await page.addStyleTag({url: '/static/css/components/version-history.css'});
}

test('multi-version recovery invalidates changed previews and confirms only once', async ({page}) => {
  await mountRecovery(page);
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('v1');
  await page.getByLabel('Prestazioni · Altra sede', {exact: true}).selectOption('v2');
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  const confirm = page.getByRole('button', {name: 'Conferma e crea una nuova versione', exact: true});
  await expect(confirm).toBeEnabled(); await expect(confirm).toBeFocused();
  expect(await page.evaluate(() => window.recoveryPreviews[0])).toEqual({currentVersionId: 'v3', mode: 'fields', selections: [{fieldKey: 'hours-school', versionId: 'v1'}, {fieldKey: 'offers-other', versionId: 'v2'}]});
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('');
  await expect(confirm).toHaveCount(0);
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  await expect(confirm).toBeEnabled(); await confirm.click();
  await expect(confirm).toBeDisabled();
  await page.locator('[data-recovery-confirm]').dispatchEvent('click');
  expect(await page.evaluate(() => window.recoveryConfirmations.length)).toBe(1);
  await page.evaluate(() => window.releaseRecoveryConfirmation());
  await expect(confirm).toBeDisabled();
  await expect(page.getByRole('status')).toContainText('Conferma inviata');
});

test('full recovery and a changed current version reject an obsolete pending preview', async ({page}) => {
  await mountRecovery(page);
  await page.getByLabel('Modalità di recupero', {exact: true}).selectOption('complete');
  await page.getByLabel('Versione completa di origine', {exact: true}).selectOption('v1');
  await page.evaluate(() => {window.deferPreview = true;});
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  await expect(page.locator('#recovery-fixture')).toHaveAttribute('aria-busy', 'true');
  expect(await page.evaluate(() => window.recoveryPreviews[0])).toEqual({currentVersionId: 'v3', mode: 'complete', completeVersionId: 'v1'});
  await page.evaluate(() => {window.recoveryComponent.update({...window.recoveryData, currentVersionId: 'v4'}); window.releaseRecoveryPreview();});
  await expect(page.locator('#recovery-fixture')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[data-recovery-confirm]')).toHaveCount(0);
  expect(await page.evaluate(() => window.recoveryConfirmations)).toEqual([]);
});

test('unoffered field origins and a mismatched provider preview cannot be confirmed', async ({page}) => {
  await mountRecovery(page);
  await page.evaluate(() => {
    const select = document.querySelector('[data-recovery-field="hours-school"]');
    const option = document.createElement('option'); option.value = 'foreign'; option.textContent = 'Foreign'; select.append(option);
  });
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('foreign');
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  expect(await page.evaluate(() => window.recoveryPreviews)).toEqual([]);
  await expect(page.getByRole('status')).toContainText('Scegli una versione');
  await page.evaluate(() => window.recoveryComponent.update({...window.recoveryData, currentVersionId: 'v4'}));
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('v1');
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Conferma e crea una nuova versione', exact: true})).toBeDisabled();
  expect(await page.evaluate(() => window.recoveryConfirmations)).toEqual([]);
});

test('server preview expiry disables confirmation while preserving diff and origins', async ({page}) => {
  await page.clock.install({time: new Date('2026-12-17T15:00:00Z')});
  await mountRecovery(page);
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('v1');
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  const confirm = page.locator('[data-recovery-confirm]');
  await expect(confirm).toBeEnabled();
  await page.clock.fastForward(300001);
  await expect(confirm).toBeDisabled();
  await expect(page.locator('[data-recovery-status]')).toContainText('Anteprima scaduta');
  await expect(page.getByText('Orari · Scuola: Versione 1', {exact: true})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Anteprima finale rispetto alla versione corrente', exact: true})).toBeVisible();
  expect(await page.evaluate(() => window.recoveryConfirmations)).toEqual([]);
});

test('confirmation checks server expiry even before a delayed timer can run', async ({page}) => {
  await page.clock.install({time: new Date('2026-12-17T15:00:00Z')});
  await mountRecovery(page);
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('v1');
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  await expect(page.locator('[data-recovery-confirm]')).toBeEnabled();
  await page.clock.setSystemTime(new Date('2026-12-17T15:06:00Z'));
  await page.locator('[data-recovery-confirm]').dispatchEvent('click');
  await expect(page.locator('[data-recovery-confirm]')).toBeDisabled();
  expect(await page.evaluate(() => window.recoveryConfirmations)).toEqual([]);
});

test('missing server expiry is never replaced with an invented client lifetime', async ({page}) => {
  await mountRecovery(page);
  await page.evaluate(() => {window.previewExpiry = null;});
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('v1');
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  await expect(page.locator('[data-recovery-confirm]')).toBeDisabled();
  expect(await page.evaluate(() => window.recoveryConfirmations)).toEqual([]);
});


test('only an explicitly unknown outcome allows a manual identical receipt retry after expiry', async ({page}) => {
  await page.clock.install({time: new Date('2026-12-17T15:00:00Z')});
  await mountRecovery(page);
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('v1');
  await page.getByRole('button', {name: 'Mostra anteprima rispetto alla corrente', exact: true}).click();
  await page.evaluate(() => {window.confirmOutcome = 'unknown';});
  await page.locator('[data-recovery-confirm]').click();
  const repeat = page.getByRole('button', {name: 'Ripeti richiesta', exact: true});
  await expect(repeat).toBeEnabled(); await expect(repeat).toBeFocused();
  await expect(page.getByLabel('Orari · Scuola', {exact: true})).toBeDisabled();
  await expect(page.locator('[data-recovery-preview]')).toBeDisabled();
  expect(await page.evaluate(() => window.recoveryConfirmations.length)).toBe(1);
  await page.clock.fastForward(360000);
  await expect(repeat).toBeEnabled();
  expect(await page.evaluate(() => window.recoveryConfirmations.length)).toBe(1);
  await page.evaluate(() => {window.confirmOutcome = 'pending';});
  await repeat.click(); await expect(repeat).toBeDisabled();
  const receipts = await page.evaluate(() => window.recoveryConfirmations);
  expect(receipts).toHaveLength(2); expect(receipts[1]).toEqual(receipts[0]);
  await page.evaluate(() => window.releaseRecoveryConfirmation());
  await expect(repeat).toHaveCount(0);
  await expect(page.locator('[data-recovery-confirm]')).toBeDisabled();
});

for (const outcome of ['refused', 'throw']) test(`a ${outcome} confirmation never becomes an inferred retryable outcome`, async ({page}) => {
  await mountRecovery(page);
  await page.getByLabel('Orari · Scuola', {exact: true}).selectOption('v1');
  await page.locator('[data-recovery-preview]').click();
  await page.evaluate(value => {window.confirmOutcome = value;}, outcome);
  await page.locator('[data-recovery-confirm]').click();
  await expect(page.locator('[data-recovery-repeat]')).toHaveCount(0);
  await expect(page.locator('[data-recovery-confirm]')).toHaveCount(0);
  await expect(page.locator('[data-recovery-preview]')).toBeEnabled();
  expect(await page.evaluate(() => window.recoveryConfirmations.length)).toBe(1);
});

test('site fact values scale with enlarged text instead of retaining the shell paragraph size', async ({page}) => {
  await mountSites(page, 'shared');
  await page.evaluate(async () => {
    const {renderSiteFacts} = await import('/static/js/features/community/site-facts.js');
    const host = document.createElement('div'); host.id = 'scaled-site-facts'; document.querySelector('main').append(host);
    host.innerHTML = renderSiteFacts({common: {}, site: {binding_id: 'school', inherited_keys: [], effective: {
      prestations: [{label: 'Lezione'}], schedules: [{scope: 'delivery', intervals: [{weekday: 1, start: '10:00', end: '12:00'}]}],
      contacts: [{channel: 'phone', value: '+3906123456', display: 'Segreteria'}], directions: 'Ingresso della scuola'}}});
  });
  await page.addStyleTag({content: 'body {font-size:200%}'});
  const sizes = await page.locator('#scaled-site-facts').evaluate(root => {
    const size = selector => parseFloat(getComputedStyle(root.querySelector(selector)).fontSize);
    return {offer: size('.r2-prestations'), hours: size('.r2-hours-row p'), contact: size('.r2-contact-row p'), directions: size('#sec-selected-site-indicazioni p'), label: size('.r2-contact-row small')};
  });
  await test.info().attach('site-fact-font-sizes', {body: JSON.stringify(sizes), contentType: 'application/json'});
  expect(sizes.hours).toBeGreaterThanOrEqual(sizes.offer);
  expect(sizes.contact).toBeGreaterThanOrEqual(sizes.offer);
  expect(sizes.directions).toBeGreaterThanOrEqual(sizes.offer);
  expect(sizes.label).toBeGreaterThanOrEqual(sizes.offer * .8);
  expect(await page.locator('[data-site-summary] > p').evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(sizes.offer);
});

for (const width of [1366, 320]) {
  test(`expired return exposes its provider recovery above the closed filters at ${width}px`, async ({page}, testInfo) => {
    await page.setViewportSize({width, height: 900});
    if (width === 320) await page.addInitScript(() => localStorage.setItem('egi-text-zoom', '200'));
    await catalogue(page);
    await page.locator('#sheet-filters [data-close]').click();
    await page.evaluate(() => window.fixtureCatalogue.error('transition_expired', [{code: 'reload_context', label: 'Riapri questo catalogo'}]));
    const summary = page.locator('#local-catalogue-summary');
    await expect(summary).toContainText('Il ritorno alla mappa è scaduto');
    await expect(summary).toContainText('senza i filtri del ritorno scaduto');
    await expect(summary).not.toContainText('1785');
    const recovery = summary.getByRole('button', {name: 'Riapri questo catalogo'});
    await expect(recovery).toBeVisible(); await expect(recovery).toBeInViewport();
    await recovery.click();
    expect(await page.evaluate(() => window.fixtureActions)).toEqual(['reload_context']);
    expect(await summary.evaluate(node => node.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
    await page.screenshot({path: testInfo.outputPath(`expired-${width}.png`)});
    for (const [code, message] of [['permission_denied', 'Accesso al contesto non disponibile'], ['invalid_context', 'Contesto non valido']]) {
      await page.evaluate(code => window.fixtureCatalogue.error(code, []), code);
      await expect(summary).toContainText(message);
      await expect(summary).not.toContainText('scaduto');
      await expect(summary.getByRole('button')).toHaveCount(0);
    }
  });
}


test('normal catalogue counts stay in Filters while warnings and expiry remain visible', async ({page}) => {
  await catalogue(page);
  await page.evaluate(() => window.fixtureCatalogue.state({context_key:'trial-opaque',catalogue_revision:'r1',result_counts:{services_total:1785,services_filtered:1785,services_with_point:1592,services_without_point:193,markers:959}}));
  await expect(page.locator('#local-catalogue-summary')).toBeHidden();
  await expect(page.locator('#catalogue-filter-counts')).toContainText('1785 servizi totali');
  await page.evaluate(() => window.fixtureCatalogue.error('transition_expired',[{code:'reload_context',label:'Riapri catalogo'}]));
  await page.locator('#sheet-filters [data-close]').click();
  await expect(page.locator('#local-catalogue-summary')).toBeVisible();
  await expect(page.locator('#local-catalogue-summary [data-catalogue-recovery]')).toBeVisible();
});


for (const width of [1366, 320]) {
  test(`trial header shows known facts and omits unavailable summary cells at ${width}px`, async ({page},testInfo) => {
    await page.setViewportSize({width,height:900});await page.goto('/map');
    await page.evaluate(async () => {
      const {createPresentation}=await import('/static/js/features/services/presentation.js');
      const model=createPresentation({snapshot:()=>({categories:[],lang:'it'}),context:{profile:{timezone:'Europe/Rome'}},translate:(key,values,fallback)=>fallback||key});
      const region=document.createElement('div');region.id='trial-header-proof';region.style.cssText='position:fixed;inset:100px 8px 8px;overflow:auto;z-index:20000;background:var(--paper)';
      region.innerHTML=model.renderServiceHeader({id:'serd',address:'Via dei Riari, 48',latitude:41.9,longitude:12.5,raw:{data_status:'egi_live_trial',name:'SERD ASL RM1 - Via dei Riari, 48',description:'ASL Roma 1',organization_raw:null,catalogue_details:{schedules:[]},geography:{state:'to_verify'}}});document.body.append(region);
    });
    const header=page.locator('#trial-header-proof');
    await expect(header.locator('.service-organizers')).toHaveCount(0);
    await expect(header.locator('[data-opening-cell]')).toBeHidden();
    await expect(header).not.toContainText('Scegli un punto di riferimento');
    await expect(header).toContainText('Posizione da verificare');
    await page.evaluate(async () => {
      const {createPresentation}=await import('/static/js/features/services/presentation.js');
      const model=createPresentation({snapshot:()=>({categories:[],lang:'it'}),context:{profile:{timezone:'Europe/Rome'}},translate:(key,values,fallback)=>fallback||key});
      document.querySelector('#trial-header-proof').innerHTML=model.renderServiceHeader({id:'known',raw:{data_status:'egi_live_trial',name:'Known service',organization_raw:'Explicit organization',hours_display:{canonical_opening:{status:'open'}},catalogue_details:{schedules:[]}}});
    });
    await expect(header.locator('.service-organizers')).toContainText('Explicit organization');
    await expect(header.locator('[data-opening-cell]')).toBeVisible();
    await expect(header.locator('[data-opening-cell]')).toContainText('Aperto');
    await page.screenshot({path:testInfo.outputPath(`trial-header-${width}.png`)});
  });
}


for (const width of [1280, 320]) {
  test(`Map projection progress stays incomplete and recovery stays visible ${width}`, async ({page}, testInfo) => {
    await page.setViewportSize({width, height: 900});
    if (width === 320) await page.addInitScript(() => localStorage.setItem('egi-text-zoom', '200'));
    await catalogue(page);
    await page.evaluate(() => window.fixtureCatalogue.contexts(window.fixtureEnvelope, 'trial-opaque'));
    await page.locator('#sheet-filters [data-close]').click();
    const summary = page.locator('#local-catalogue-summary');
    await expect(summary).toBeVisible();
    await expect(summary).toHaveAttribute('data-state', 'loading');
    await expect(page.locator('#catalogue-filter-counts')).toBeEmpty();
    await expect(page.locator('#catalogue-removed-filters')).toBeHidden();
    await page.evaluate(() => window.fixtureCatalogue.progress({context_key: 'trial-opaque', catalogue_revision: 'r1', loaded: 200, total: 10000}));
    await expect(summary).toContainText('200 di 10000 schede ricevute');
    await expect(summary).not.toContainText('servizi totali');
    await expect(page.locator('#catalogue-filter-counts')).toBeEmpty();
    const currentText = await summary.textContent();
    for (const [context_key, catalogue_revision] of [['other', 'r1'], ['trial-opaque', 'old']]) {
      await page.evaluate(value => window.fixtureCatalogue.progress({...value, loaded: 9999, total: 10000}), {context_key, catalogue_revision});
      await expect(summary).toHaveText(currentText);
    }
    for (const [loaded, total] of [[-1, 10000], [10001, 10000], [2, '10000']]) {
      await page.evaluate(value => window.fixtureCatalogue.progress({context_key: 'trial-opaque', catalogue_revision: 'r1', ...value}), {loaded, total});
      await expect(summary).toHaveAttribute('data-state', 'loading');
      await expect(summary).not.toContainText('schede ricevute');
      await expect(page.locator('#catalogue-filter-counts')).toBeEmpty();
    }
    await page.evaluate(() => window.fixtureCatalogue.progress({context_key: 'trial-opaque', catalogue_revision: 'r1', loaded: 10000, total: 10000}));
    await expect(summary).toHaveAttribute('data-state', 'loading');
    await expect(page.locator('#catalogue-filter-counts')).toBeEmpty();
    await page.screenshot({path: testInfo.outputPath('projection-complete-blocks-still-loading.png')});
    await page.evaluate(() => window.fixtureCatalogue.state({context_key: 'trial-opaque', catalogue_revision: 'r1', result_counts: {services_total: 10000, services_filtered: 10000, services_with_point: 8000, services_without_point: 2000, markers: 7000}}));
    await expect(summary).toHaveAttribute('data-state', 'ready');
    await expect(summary).toBeHidden();
    await expect(page.locator('#catalogue-filter-counts')).toContainText('10000 servizi totali');
    await page.evaluate(() => window.fixtureCatalogue.progress({context_key: 'trial-opaque', catalogue_revision: 'r1', loaded: 1, total: 10000}));
    await expect(summary).toHaveAttribute('data-state', 'ready');
    await expect(page.locator('#catalogue-filter-counts')).toContainText('10000 servizi totali');
    await page.evaluate(() => window.fixtureCatalogue.error('map_projection_expired', [{code: 'reload_context', label: 'Ricarica questo catalogo'}]));
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('Il caricamento del catalogo è scaduto');
    await expect(summary).not.toContainText('ritorno');
    await expect(page.locator('#catalogue-filter-counts')).toBeEmpty();
    await summary.getByRole('button', {name: 'Ricarica questo catalogo', exact: true}).click();
    expect(await page.evaluate(() => window.fixtureActions)).toEqual(['reload_context']);
    await page.screenshot({path: testInfo.outputPath('projection-expired-recovery.png')});
    await page.evaluate(() => window.fixtureCatalogue.error('permission_denied', []));
    await expect(summary).toContainText('Accesso al contesto non disponibile');
    await expect(summary.getByRole('button')).toHaveCount(0);
    await expect(page.locator('#catalogue-actions button')).toHaveCount(0);
    await page.evaluate(() => window.fixtureCatalogue.progress({context_key: 'trial-opaque', catalogue_revision: 'r1', loaded: 10000, total: 10000}));
    await expect(summary).toHaveAttribute('data-state', 'error');
    await expect(page.locator('#catalogue-filter-counts')).toBeEmpty();
    await page.evaluate(() => window.fixtureCatalogue.error('context_unavailable', [{code: 'reload_context', label: 'Riprova il caricamento'}]));
    await expect(summary.getByRole('button', {name: 'Riprova il caricamento', exact: true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => window.fixtureCatalogue.contexts(window.fixtureEnvelope, 'trial-opaque'));
    await expect(summary).toHaveAttribute('data-state', 'loading');
    await expect(page.locator('#catalogue-problem')).toBeHidden();
    await expect(summary.getByRole('button')).toHaveCount(0);
    await expect(page).toHaveURL(/__fixtures\/catalogue/);
  });
}

test('Consulta switches views, jumps by letter and opens details', async ({page}) => {
  await page.goto('/community/consulta?vista=servizi');
  const results = page.locator('[data-results]');
  await expect(results.locator('.consulta-row')).toHaveCount(3);
  await expect(results.locator('.consulta-letter')).toHaveText(['A', 'B', 'M']);
  await expect(results.locator('.consulta-row').first()).toContainText('Ascolto');
  await expect(results.locator('.consulta-prestations').first()).not.toContainText('Ascolto');
  await expect(results.locator('.consulta-row').filter({hasText: 'Mensa serale'})).toContainText('Pasto caldo');
  await expect(results.locator('.consulta-row').filter({hasText: 'Mensa serale'})).toContainText('2 servizi qui');
  const index = page.locator('.consulta-index');
  await expect(index.locator('button:not([disabled])')).toHaveCount(3);
  await index.locator('[data-letter-jump="M"]').click();
  await expect(page.locator('#consulta-M')).toBeInViewport();

  await page.locator('[data-view=enti]').click();
  await expect(page).toHaveURL(/vista=enti/);
  const egidio = results.locator('.org-card').filter({hasText: "Comunità di Sant'Egidio"});
  await expect(egidio.locator('.consulta-children li')).toHaveText([/Monti/, /Trastevere/]);
  await egidio.click();
  const dialog = page.locator('#consulta-dialog');
  await expect(dialog.locator('.consulta-group')).toHaveText(['Monti', 'Trastevere']);
  await dialog.locator('.consulta-row').filter({hasText: 'Ascolto'}).click();
  await expect(dialog.locator('#detail-content')).toContainText('Ascolto');
  await dialog.getByRole('button', {name: '← Indietro'}).click();
  await expect(dialog.locator('.consulta-group')).toHaveCount(2);
  await dialog.getByRole('button', {name: 'Chiudi'}).click();
  await expect(dialog).not.toBeVisible();

  await page.locator('[data-view=luoghi]').click();
  const place = results.locator('.place-card').filter({hasText: 'Centro Uno'});
  await expect(place.locator('.place-service-count')).toHaveText('2 servizi');
  await expect(place.locator('.place-transit-summary')).toContainText('Centro');
  await expect(place.locator('.category-badge')).toHaveCount(0);
  await expect(results.locator('.place-card').filter({hasText: 'Via Due 2'}).locator('.place-service-address')).toHaveCount(0);

  await page.locator('[data-format=tabella]').click();
  await expect(results.locator('.consulta-letter-row')).toHaveText(['C', 'V']);
  await page.locator('[data-search]').fill('biblioteca');
  await expect(results.locator('tbody tr[role=button]')).toHaveCount(1);
});

for (const width of [1280, 390]) {
  test(`Community brand shares the full-width bar and the menu starts below it at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/community');
    const toolbar = page.locator('.egi-workspace-toolbar');
    const panel = page.locator('#community-navigation');
    const toggle = page.locator('[data-nav-toggle]');
    await expect(toolbar.locator('.egi-mark img')).toHaveAttribute('alt', 'EGI');
    await expect(panel.locator('.egi-mark')).toHaveCount(0);
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    await expect(panel).toBeVisible();
    const buttonBox = await toggle.boundingBox();
    const brandBox = await toolbar.locator('.egi-mark').boundingBox();
    expect(brandBox.x).toBeGreaterThanOrEqual(buttonBox.x + buttonBox.width);
    const bar = await toolbar.boundingBox();
    expect(Math.abs(bar.x)).toBeLessThanOrEqual(1);
    const documentWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(Math.abs(bar.width - documentWidth)).toBeLessThanOrEqual(1);
    await expect.poll(async () => {
      const a = await panel.boundingBox(), b = await toolbar.boundingBox();
      return a.y >= b.y + b.height - 1;
    }).toBe(true);
    await page.keyboard.press('Escape');
  });
}
