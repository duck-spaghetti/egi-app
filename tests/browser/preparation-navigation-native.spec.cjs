/** Actual B session/editor/DB saves with C navigation; refusals remain visible. */
const {test, expect} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
/* global document, localStorage, globalThis */
const PID = '96000000-0000-0000-0000-000000000001';
const EDITOR = '/community/catalogo?preparation=' + PID + '&scheda=context-root';
test.beforeEach(async ({page}) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' && url.port === '55136' ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    globalThis.__navigationApprovals = 0;
    document.addEventListener('egi:community-navigation-approved', () => {globalThis.__navigationApprovals++;});
  });
});
async function openEditor(page, name) {
  await page.goto(EDITOR);
  await expect(page.locator('#selected-title')).toBeVisible();
  await page.locator('#tab-edit').click();
  await page.getByRole('textbox', {name: 'Nome del servizio', exact: true}).fill(name);
}
test('successful real save precedes the mobile navigation approval', async ({page}) => {
  await openEditor(page, 'C native saved before navigation');
  const saves = [];
  page.on('response', response => {if (response.url().includes('/api/queue/draft')) saves.push(response.status());});
  await page.locator('[data-nav-toggle]').click();
  await page.locator('#community-navigation').getByRole('link', {name: 'Preparazioni', exact: true}).click();
  await expect(page).toHaveURL(/\/community\/preparazioni$/);
  expect(saves).toEqual([200]);
  await expect(page.locator('#community-navigation')).not.toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('egi.community.navigation.v1')).mobile)).toBe(true);
  await page.reload();
  await expect(page.locator('#community-navigation')).toBeVisible();
  await page.goto(EDITOR);
  await page.keyboard.press('Escape');
  await page.locator('#tab-edit').click();
  await expect(page.getByRole('textbox', {name: 'Nome del servizio', exact: true})).toHaveValue('C native saved before navigation');
});
test('cancelled union departure keeps mobile focus and emits no approval', async ({page}) => {
  await page.goto('/community/preparazioni');
  await page.locator('[name="title"]').fill('C native unconfirmed union');
  const mutations = [];
  page.on('request', request => {if (request.method() !== 'GET') mutations.push(request.url());});
  await page.locator('[data-nav-toggle]').click();
  const link = page.locator('#community-navigation').getByRole('link', {name: 'Panoramica', exact: true});
  await link.click();
  await expect(page.locator('#union-message')).toContainText('Abbandona unione');
  await expect(page.locator('#community-navigation')).toBeVisible();
  await expect(link).toBeFocused();
  expect(await page.evaluate(() => globalThis.__navigationApprovals)).toBe(0);
  expect(mutations).toEqual([]);
  await expect(page).toHaveURL(/\/community\/preparazioni$/);
});
test('actual server token refusal preserves unsaved input, drawer focus and preferences', async ({page}) => {
  await openEditor(page, 'C native refused input must remain');
  const refusals = [];
  await page.route('**/api/queue/draft*', async route => {
    const headers = {...route.request().headers()};
    delete headers['x-egi-local-token'];
    const response = await route.fetch({headers});
    refusals.push(response.status());
    await route.fulfill({response});
  });
  await page.locator('[data-nav-toggle]').click();
  const link = page.locator('#community-navigation').getByRole('link', {name: 'Preparazioni', exact: true});
  await link.click();
  await expect.poll(() => refusals.length).toBe(1);
  expect(refusals).toEqual([403]);
  await expect(page.locator('#message')).toContainText('Sessione o permesso non disponibili');
  await expect(page.locator('#community-navigation')).toBeVisible();
  await expect(link).toBeFocused();
  expect(await page.evaluate(() => globalThis.__navigationApprovals)).toBe(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('egi.community.navigation.v1')).mobile)).toBe(true);
  await expect(page).toHaveURL(/\/community\/catalogo\?/);
  await expect(page.getByRole('textbox', {name: 'Nome del servizio', exact: true})).toHaveValue('C native refused input must remain');
});
