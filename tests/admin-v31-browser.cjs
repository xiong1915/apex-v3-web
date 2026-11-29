// Explicit localhost fixtures. No production sync, AI, account or email operations.
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3100';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw Error('Localhost required');

const admin = { id: 'local-admin', email: 'admin@example.invalid' };

(async () => {
  const browser = process.env.QA_WEBKIT ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const status of [401, 403, 503]) {
      const page = await browser.newPage();
      const calls = [];
      await page.route('**/api/auth/session', route => route.fulfill({ json: { user: null, session: null } }));
      await page.route('**/api/admin/**', route => {
        calls.push(new URL(route.request().url()).pathname);
        return route.fulfill({ status, json: { error: '本地身份服务暂不可用' } });
      });
      await page.goto(base + '/admin');
      if (status === 401) await page.waitForURL('**/login?returnUrl=/admin');
      if (status === 403) await page.getByRole('heading', { name: /访问被拒绝/ }).waitFor();
      if (status === 503) await page.getByRole('alert').filter({ hasText: '本地身份服务暂不可用' }).waitFor();
      assert.deepEqual([...new Set(calls)], ['/api/admin/access']);
      assert.equal(await page.locator('.admin-workspace').count(), 0);
      await page.close();
    }

    const page = await browser.newPage();
    await page.route('**/api/auth/session', route => route.fulfill({ json: { user: admin, session: null } }));
    await page.route('**/api/admin/**', route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname.endsWith('/access')) return route.fulfill({ json: { user: admin } });
      if (pathname.endsWith('/overview')) return route.fulfill({ json: { deployment: { buildId: 'private-fixture-build' }, health: {}, f1: {} } });
      if (pathname.endsWith('/f1')) {
        if (route.request().method() === 'POST') return route.fulfill({ status: 403, body: 'Forbidden' });
        return route.fulfill({ json: { season: '2026', cutoffDesc: '仅本地积分数据' } });
      }
      throw new Error('Unexpected admin request ' + pathname);
    });
    await page.goto(base + '/admin');
    await page.getByText('版本与运行环境', { exact: true }).click();
    await page.getByText('private-fixture-build', { exact: true }).waitFor();
    await page.locator('.admin-tabs').getByRole('button', { name: 'F1 数据调度' }).click();
    await page.getByRole('button', { name: '立即手动同步' }).click();
    await page.getByRole('heading', { name: /访问被拒绝/ }).waitFor();
    assert.equal(await page.locator('.admin-workspace').count(), 0);
    assert.equal(await page.getByText('private-fixture-build', { exact: true }).count(), 0);
    console.log('PASS: login, denied and unavailable states; no MFA request; private workspace clears when permissions change');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
