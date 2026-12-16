/** Visible local navigation and map identity against synthetic production templates. */
const {test, expect} = require(process.env.EGI_PLAYWRIGHT_MODULE || '@playwright/test');
/* global window, document, localStorage, getComputedStyle */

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
  await expect(panel.getByRole('link', {name: 'Catalogo dati', exact: true})).toHaveAttribute('href', '/community/catalogo?vista=dati&servizio=public-one#catalogo');
  await expect(panel.locator('.egi-nav-unavailable').filter({hasText: 'Pubblicazione'})).toBeVisible();
  await toggle.click();
  await expect(panel).not.toBeVisible();
  await page.reload();
  await expect(toggle).toHaveText('Apri navigazione');
  await toggle.click();
  await page.getByRole('link', {name: 'Preparazioni', exact: true}).click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('link', {name: 'Preparazioni', exact: true})).toHaveAttribute('aria-current', 'page');
  await page.goto('/community?publication=1');
  await expect(panel.getByRole('link', {name: 'Pubblicazione', exact: true})).toHaveAttribute('href', '/community/pubblicazione');
});

test('mobile focus, escape, transient close and viewport preferences', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/community');
  const panel = page.locator('#community-navigation');
  const toggle = page.locator('[data-nav-toggle]');
  await expect(toggle).toHaveText('Apri navigazione');
  await expect(panel).not.toBeVisible();
  await toggle.click();
  await expect(panel).toHaveAttribute('role', 'dialog');
  await expect(panel.locator('.egi-mark')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(panel.locator('.map-return')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.locator('.egi-mark')).toBeFocused();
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
