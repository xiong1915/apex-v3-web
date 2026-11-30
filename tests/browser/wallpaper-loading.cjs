const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3100';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Localhost required');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.addInitScript(() => {
        new MutationObserver(() => {
          if (!window.videoMountedAt && document.querySelector('.wallpaper-video')) {
            window.videoMountedAt = performance.now();
          }
        }).observe(document, { childList: true, subtree: true });
      });
      const posterRequests = [];
      page.on('request', request => { if (/nachoneko-hd-poster\./.test(request.url())) posterRequests.push(request.url()); });
      const videoRequest = page.waitForRequest(request => /\.mp4$/.test(request.url()));
      await page.goto(base + '/login', { waitUntil: 'load' });
      await page.locator('.wallpaper-poster').waitFor();
      const request = await videoRequest;
      await page.waitForFunction(() => document.querySelector('video.wallpaper-video')?.currentTime > 0.1);
      const timing = await page.evaluate(() => ({
        load: performance.getEntriesByType('navigation')[0].loadEventEnd,
        video: window.videoMountedAt
      }));
      assert.ok(timing.video - timing.load >= 700, JSON.stringify({ width, ...timing }));
      assert.equal(posterRequests.length, 1, 'one poster request even after video mounts');
      assert.ok(posterRequests[0].endsWith('nachoneko-hd-poster.webp'));
      assert.ok(request.url().endsWith(width < 768 ? 'nachoneko-portrait-720.mp4' : 'nachoneko-1440.mp4'));
      console.log('PASS width=' + width + ' video started ' + Math.round(timing.video - timing.load) + 'ms after initial load');
      await page.close();
    }

    const quiet = await browser.newPage({ reducedMotion: 'reduce' });
    let videoRequests = 0;
    quiet.on('request', request => { if (/\.mp4$/.test(request.url())) videoRequests++; });
    await quiet.goto(base + '/login', { waitUntil: 'load' });
    await quiet.locator('.wallpaper-poster').waitFor();
    await quiet.waitForTimeout(1000);
    assert.equal(videoRequests, 0);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
