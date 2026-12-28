/** Uncovered shell paths on pinned B production templates; no database/writer claims. */
const {test, expect} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
/* global document, localStorage, sessionStorage, DOMException, CustomEvent */
const LIBRARY = '/community/preparazioni';
const ROOT = LIBRARY + '/96000000-0000-0000-0000-000000000001';
const ARCHIVE = LIBRARY + '/96000000-0000-0000-0000-000000000003';
test.beforeEach(async ({page, baseURL}) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' && url.origin === new URL(baseURL).origin ? route.continue() : route.abort();
  });
});
test('real B detail and archive retain the preparation navigation selection', async ({page}) => {
  for (const route of [LIBRARY, ROOT, ARCHIVE]) {
    await page.goto(route);
    await expect(page.locator('#preparation-library-workspace')).toBeVisible();
    const nav = page.locator('#community-navigation');
    // The library is a general page; a preparation's own page is its context overview.
    const current = route === LIBRARY ? nav.getByRole('link', {name: 'Preparazioni', exact: true})
      : nav.locator('.egi-nav-context').getByRole('link', {name: 'Panoramica', exact: true});
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', {name: 'Pubblicazione', exact: true})).toHaveCount(0);
    await expect(nav.locator('.egi-nav-unavailable').filter({hasText: 'Amministrazione'})).toBeVisible();
    expect(await page.locator('#community-navigation').count()).toBe(1);
  }
});
test('desktop visibility persists through actual library detail and archive', async ({page}) => {
  await page.goto(LIBRARY);
  await page.locator('[data-nav-toggle]').click();
  await page.getByRole('link', {name: /Preparazione sintetica/}).click();
  await expect(page).toHaveURL(new RegExp(ROOT + '$'));
  await expect(page.locator('#community-navigation')).not.toBeVisible();
  await page.locator('[data-nav-toggle]').click();
  await page.getByRole('link', {name: 'Tutte le preparazioni', exact: true}).click();
  await page.getByRole('link', {name: /Archivio sintetico/}).click();
  await expect(page.locator('#community-navigation')).toBeVisible();
  await expect(page.getByText('Archivio conservato', {exact: false})).toBeVisible();
});
test('mobile keeps the drawer and focus when B refuses leaving an unfinished union', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(LIBRARY);
  await page.getByText('Unisci preparazioni compatibili', {exact:true}).click();
  await page.locator('[name="title"]').fill('Intenzione non confermata');
  await page.locator('[data-nav-toggle]').click();
  const link = page.locator('#community-navigation').getByRole('link', {name: 'Home', exact: true});
  await link.click();
  await expect(page.locator('#union-message')).toContainText('Abbandona unione');
  await expect(page).toHaveURL(new RegExp(LIBRARY + '$'));
  await expect(page.locator('#community-navigation')).toBeVisible();
  await expect(link).toBeFocused();
  await expect(page.locator('[name="title"]')).toHaveValue('Intenzione non confermata');
});
test('actual B library and archive retain usable shell at 200 percent text', async ({page}, info) => {
  await page.addInitScript(() => localStorage.setItem('egi-text-zoom', '200'));
  for (const route of [LIBRARY, ROOT, ARCHIVE]) {
    await page.setViewportSize({width: 320, height: 844});
    await page.goto(route);
    await page.locator('[data-nav-toggle]').click();
    const nav = page.locator('#community-navigation');
    await expect(nav).toHaveAttribute('aria-modal', 'true');
    const final = nav.getByRole('link', {name: 'EGI Map ↗', exact: true});
    await final.scrollIntoViewIfNeeded();
    await expect(final).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-nav-toggle]')).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({path: info.outputPath(route === LIBRARY ? 'library-200.png' : route === ROOT ? 'detail-200.png' : 'archive-200.png'), fullPage: true});
  }
});
test('denied browser preferences still allow drawer focus and opening real preparations', async ({page}) => {
  await page.addInitScript(() => {
    for (const key of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, key, {get() {throw new DOMException('Denied', 'SecurityError');}});
  });
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(LIBRARY);
  await page.locator('[data-nav-toggle]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-nav-toggle]')).toBeFocused();
  await page.getByRole('link', {name: /Preparazione sintetica/}).click();
  await expect(page.getByRole('heading', {name: 'Preparazione sintetica', exact: true})).toBeVisible();
});


test('failed asynchronous leave guard retains visible focus and does not arm a transient close', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(LIBRARY);
  await page.evaluate(async () => {
    const {bindPreparationNavigation} = await import('/static/js/features/community/local-request.js');
    bindPreparationNavigation({beforeLeave: async () => {throw Error('Synthetic save refusal');},
      onError: () => {document.getElementById('union-message').textContent = 'Salvataggio non confermato (fixture)';}});
  });
  await page.locator('[data-nav-toggle]').click();
  const link = page.locator('#community-navigation').getByRole('link', {name: 'Home', exact: true});
  await link.click();
  await expect(page.locator('#union-message')).toContainText('Salvataggio non confermato');
  await expect(page.locator('#community-navigation')).toBeVisible();
  await expect(link).toBeFocused();
  expect(await page.evaluate(() => sessionStorage.getItem('egi.community.navigation.v1.transient'))).toBeNull();
  await expect(page).toHaveURL(new RegExp(LIBRARY + '$'));
});
test('approved private event closes only the drawer and preserves the mobile preference', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(LIBRARY);
  await page.locator('[data-nav-toggle]').click();
  await page.locator('#community-navigation').getByRole('link', {name: 'Home', exact: true})
    .evaluate(element => element.dispatchEvent(new CustomEvent('egi:community-navigation-approved', {bubbles: true})));
  await expect(page.locator('#community-navigation')).not.toBeVisible();
  await expect(page).toHaveURL(new RegExp(LIBRARY + '$'));
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('egi.community.navigation.v1')).mobile)).toBe(true);
  await page.reload();
  await expect(page.locator('#community-navigation')).not.toBeVisible();
  await page.reload();
  await expect(page.locator('#community-navigation')).toBeVisible();
});


test('real B emitter closes after its successful asynchronous guard', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(LIBRARY);
  await page.evaluate(async () => {
    const {bindPreparationNavigation} = await import('/static/js/features/community/local-request.js');
    bindPreparationNavigation({beforeLeave: async () => true});
  });
  await page.locator('[data-nav-toggle]').click();
  await page.locator('#community-navigation').getByRole('link', {name: 'Home', exact: true}).click();
  await expect(page).toHaveURL(/\/community$/);
  await expect(page.locator('#community-navigation')).not.toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('egi.community.navigation.v1')).mobile)).toBe(true);
  await page.reload();
  await expect(page.locator('#community-navigation')).toBeVisible();
});

for (const width of [390, 629, 700]) {
  test(`stacked moderation panels do not overlap at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 662});
    // Keep real production markup and CSS; editorial reads are outside this fixture.
    await page.route('**/static/community/app.js', route => route.fulfill({body: '', contentType: 'text/javascript'}));
    await page.goto('/community/catalogo');
    await page.evaluate(() => {
      document.querySelector('#duplicates').hidden = true;
      document.querySelector('#moderation').hidden = false;
      document.querySelector('#empty').hidden = true;
      document.querySelector('#desk').hidden = false;
      document.querySelector('#selected-title').textContent = 'Scuola popolare di italiano — Casa dei Diritti Sociali';
      const results = document.querySelector('#results');
      for (let index = 0; index < 10; index++) {
        const row = document.createElement('button');
        row.className = 'result';
        row.textContent = 'Servizio con una descrizione estesa e segnalazioni del revisore da valutare';
        results.append(row);
      }
    });
    await page.evaluate(() => document.fonts.ready);
    const geometry = await page.evaluate(() => {
      const catalogue = document.querySelector('#moderation > .catalogue');
      const workspace = document.querySelector('#moderation > .workspace');
      const footer = catalogue.querySelector('.pagination');
      return {workspaceTop: workspace.getBoundingClientRect().top,
        catalogueBottom: catalogue.getBoundingClientRect().bottom,
        footerBottom: footer.getBoundingClientRect().bottom};
    });
    expect(geometry.workspaceTop).toBeGreaterThanOrEqual(geometry.footerBottom);
    expect(geometry.workspaceTop).toBeGreaterThanOrEqual(geometry.catalogueBottom);
  });
}
