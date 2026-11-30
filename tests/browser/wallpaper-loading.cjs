const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');

const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3100';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Localhost required');

(async () => {
  const browser = process.env.QA_WEBKIT ? await webkit.launch({ headless: true }) :
    await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [width, asset, dimensions] of [
      [390, 'early-morning-forest-portrait.webp', [2160, 3840]],
      [1440, 'early-morning-forest-4k.webp', [3840, 2160]]
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const requests = [];
      page.on('request', request => { if (request.url().includes('/wallpapers/')) requests.push(request.url()); });
      await page.addInitScript(() => {
        new MutationObserver(() => {
          if (!window.forestMotionAt && document.querySelector('.forest-motion')) window.forestMotionAt = performance.now();
        }).observe(document, { childList: true, subtree: true });
      });
      await page.goto(base + '/login', { waitUntil: 'load' });
      const poster = page.locator('.wallpaper-poster');
      const image = await poster.evaluate(async img => {
        await img.decode();
        return { url: img.currentSrc, dimensions: [img.naturalWidth, img.naturalHeight] };
      });
      assert.deepEqual(image.dimensions, dimensions);
      assert.ok(image.url.endsWith(asset));
      await page.locator('.forest-motion').waitFor();
      const delay = await page.evaluate(() => window.forestMotionAt - performance.getEntriesByType('navigation')[0].loadEventEnd);
      assert.ok(delay >= 700, 'visual effects start after the initial page load');
      assert.deepEqual(requests, [base + '/wallpapers/' + asset], 'exactly one matching 4K image and no video');
      await page.close();
      console.log('PASS width=' + width + ', ' + dimensions.join('×') + ', motion began after ' + Math.round(delay) + ' ms');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
