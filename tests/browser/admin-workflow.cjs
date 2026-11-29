// Exercise the real admin UI with isolated localhost API fixtures.
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3100';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw Error('Localhost required');

const users = Array.from({ length: 23 }, (_, index) => ({
  id: 'local-' + index,
  displayName: '本地用户 ' + index,
  email: 'local' + index + '@example.invalid',
  isVerified: index % 2 === 0,
  role: '普通用户',
  provider: 'email',
  createdAt: '2026-11-28T00:00:00Z',
}));
const syncSummary = {
  calendar: { success: false, source: 'lkg' },
  drivers: { success: false, source: 'lkg' },
  constructors: { success: false, source: 'unavailable' },
  lastResult: { success: false, source: 'unavailable' },
};

(async () => {
  const browser = process.env.QA_WEBKIT ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    const requests = [], errors = [];
    let failUsers = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/auth/session', route => route.fulfill({ json: { user: { id: 'local-admin' }, session: null } }));
    await page.route('**/api/admin/**', async route => {
      const method = route.request().method();
      const url = new URL(route.request().url());
      requests.push(method + ' ' + url.pathname);
      if (url.pathname.endsWith('/access')) return route.fulfill({ json: { user: { id: 'local-admin' } } });
      if (url.pathname.endsWith('/f1')) {
        if (method === 'POST') return route.fulfill({
          status: 503,
          json: { outcome: 'snapshot', message: '继续使用已有快照', details: { summary: syncSummary } },
        });
        return route.fulfill({ json: { season: '2026', source: 'lkg', upstreamSyncSuccess: false, cutoffDesc: '本地快照' } });
      }
      if (url.pathname.endsWith('/users')) {
        if (failUsers) return route.fulfill({ status: 503, json: { error: '本地用户目录故障' } });
        const search = url.searchParams.get('q') || '';
        const verification = url.searchParams.get('verification') || 'all';
        const filtered = users.filter(user => user.email.includes(search) &&
          (verification === 'all' || user.isVerified === (verification === 'verified')));
        const offset = (Number(url.searchParams.get('page') || 1) - 1) * 20;
        return route.fulfill({ json: { total: filtered.length, hasNext: offset + 20 < filtered.length, users: filtered.slice(offset, offset + 20) } });
      }
      if (url.pathname.endsWith('/ai/logs')) return route.fulfill({ json: { total: 1, logs: [{
        id: 'log-1', userId: users[21].id, userEmail: users[21].email, userDisplayName: users[21].displayName,
        model: 'local-only', durationMs: 400, tokensEstimated: 60, outcome: 'success', createdAt: '2026-11-28T00:00:00Z',
        clientIp: '203.0.113.3', response: '未展示的旧对话内容',
      }] } });
      if (url.pathname.endsWith('/ai')) return route.fulfill({ json: { provider: 'fixture', totalRequests: 24, limits: {} } });
      if (url.pathname.endsWith('/overview')) return route.fulfill({ json: { health: {}, deployment: {}, f1: {} } });
      throw new Error('Unexpected admin request ' + url.pathname);
    });

    await page.goto(base + '/admin?tab=f1');
    await page.getByRole('heading', { name: /赛事同步/ }).waitFor();
    assert.deepEqual([...new Set(requests)], ['GET /api/admin/access', 'GET /api/admin/f1']);
    await page.getByRole('button', { name: '立即手动同步' }).click();
    await page.getByRole('alert').filter({ hasText: '继续使用已有快照' }).waitFor();
    assert.equal(await page.locator('.admin-sync-result dt').count(), 4);
    assert.equal(await page.getByRole('button', { name: /冷却中/ }).isDisabled(), true);
    assert.equal(requests.filter(request => request.startsWith('POST')).length, 1);

    await page.locator('.admin-tabs').getByRole('button', { name: '用户管理' }).click();
    const directory = page.getByRole('region', { name: '用户列表' });
    await directory.getByText(users[0].email, { exact: true }).waitFor();
    assert.equal(await directory.locator('tbody tr').count(), 20);
    await page.getByRole('button', { name: '下一页' }).click();
    await directory.getByText(users[21].email, { exact: true }).waitFor();
    assert.equal(await directory.locator('tbody tr').count(), 3);

    failUsers = true;
    await page.getByRole('button', { name: '刷新当前栏目' }).click();
    await page.getByRole('alert').filter({ hasText: '本地用户目录故障' }).waitFor();
    assert.equal(await directory.getByText(users[21].email, { exact: true }).isVisible(), true);
    failUsers = false;
    await page.getByRole('button', { name: '重试读取' }).click();
    await page.getByRole('alert').filter({ hasText: '本地用户目录故障' }).waitFor({ state: 'hidden' });

    await page.getByRole('searchbox', { name: '搜索用户' }).fill(users[21].email);
    await page.getByLabel('邮箱验证状态').selectOption('verified');
    await directory.getByText('没有符合筛选条件的用户').waitFor();
    await page.getByLabel('邮箱验证状态').selectOption('pending');
    await directory.getByText(users[21].email, { exact: true }).waitFor();
    assert.equal(await directory.locator('tbody tr').count(), 1);
    const auditRead = page.waitForRequest(request => new URL(request.url()).searchParams.get('userId') === users[21].id);
    await directory.getByRole('button', { name: /查看.*AI 请求/ }).click();
    await auditRead;
    const records = page.getByRole('region', { name: '请求记录列表' });
    await records.getByText('local-only', { exact: true }).waitFor();
    assert.doesNotMatch(await records.innerText(), /203\.0\.113|未展示的旧对话内容/);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no page overflow at ' + width);
      if (process.env.QA_ARTIFACT_DIR) {
        await page.screenshot({ path: path.join(process.env.QA_ARTIFACT_DIR, 'admin-requests-' + width + '.png') });
      }
    }
    await page.goBack();
    await page.getByRole('searchbox', { name: '搜索用户' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: scoped admin loading, sync fallback and cooldown, user pagination/filter/error recovery, private request metadata and narrow layouts');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
