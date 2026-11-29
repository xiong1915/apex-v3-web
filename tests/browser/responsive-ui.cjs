const assert = require('node:assert/strict');
const { webkit } = require('playwright');

const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3308';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw Error('Localhost required');

(async () => {
  const browser = await webkit.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route('**/api/auth/session', route => route.fulfill({
      json: { user: { id: 'nav-fixture', email: 'fixture@example.invalid' }, session: null }
    }));
    await page.route('**/api/profile', route => route.fulfill({
      json: { profile: { id: 'nav-fixture', display_name: '用于验证长昵称的测试账号', favorite_team_ids: [] } }
    }));
    await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
    const header = page.locator('.site-header');
    const navigation = header.getByRole('navigation', { name: '主导航' });
    const toggle = header.getByRole('button', { name: '切换导航菜单' });
    const drawer = header.getByRole('dialog', { name: '网站导航' });
    const hrefs = ['/#race', '/races', '/standings', '/live', '/drivers', '/teams'];
    await header.locator('.account-button').waitFor();

    for (const width of [1440, 1280, 1100, 1024, 912, 800, 768]) {
      await page.setViewportSize({ width, height: width === 600 ? 390 : 900 });
      assert.equal(await toggle.isVisible(), false, String(width));
      assert.deepEqual(await navigation.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href'))), hrefs);
      assert.ok(await navigation.evaluate(nav => {
        const first = nav.getBoundingClientRect();
        const actions = nav.nextElementSibling.getBoundingClientRect();
        const brand = nav.previousElementSibling.getBoundingClientRect();
        return first.left >= brand.right && first.right <= actions.left && actions.right <= innerWidth &&
          [...nav.querySelectorAll('a')].every(link => link.scrollWidth <= link.clientWidth);
      }), 'All navigation links and account controls fit at ' + width);
    }

    for (const width of [767, 600, 390, 320]) {
      await page.setViewportSize({ width, height: width === 600 ? 390 : 900 });
      assert.equal(await navigation.isVisible(), false);
      const size = await toggle.boundingBox();
      assert.ok(size && size.width >= 44 && size.height >= 44);
      await toggle.click();
      await drawer.waitFor();
      for (const href of hrefs) assert.ok(await drawer.locator('a[href="' + href + '"]').isVisible());
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'detached' });
      assert.ok(await toggle.evaluate(button => document.activeElement === button));
    }

    await toggle.click();
    await drawer.waitFor();
    assert.ok(await page.locator('main').evaluate(main => main.inert));
    await page.setViewportSize({ width: 768, height: 900 });
    await drawer.waitFor({ state: 'detached' });
    assert.ok(await navigation.isVisible());
    await page.waitForFunction(() => !document.querySelector('main')?.inert);
    assert.ok(await header.locator('.nav-brand').evaluate(brand => document.activeElement === brand));
    await header.locator('.account-button').focus();
    await page.setViewportSize({ width: 767, height: 900 });
    await page.waitForFunction(() => document.activeElement?.classList.contains('mobile-nav-toggle'));
    await page.setViewportSize({ width: 768, height: 900 });
    await page.waitForFunction(() => document.activeElement?.classList.contains('nav-brand'));

    await page.goto(base + '/races/22', { waitUntil: 'domcontentloaded' });
    const tabs = page.getByRole('tablist', { name: '分站内容' }).getByRole('tab');
    const panel = page.getByRole('tabpanel');
    await tabs.nth(1).waitFor();
    const count = await tabs.count();
    assert.ok(count > 1, 'Race detail has multiple tabs');
    await tabs.first().focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
    assert.equal(await panel.getAttribute('aria-labelledby'), await tabs.nth(1).getAttribute('id'));
    await page.keyboard.press('Home');
    assert.equal(await tabs.first().getAttribute('aria-selected'), 'true');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await tabs.last().getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Home');
    const results = panel.locator('.result-panel');
    assert.ok(await results.evaluate(element => element.scrollWidth > element.clientWidth));
    assert.ok(await results.getByText('左右滑动查看完整赛果').isVisible());
    console.log('PASS responsive navigation, drawer focus, keyboard race tabs and tablet results hint');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
