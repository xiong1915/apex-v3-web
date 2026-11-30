const assert = require('node:assert/strict');
const { webkit } = require('playwright');

const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3307';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) {
  throw new Error('Run the helmet test against localhost.');
}

(async () => {
  const browser = await webkit.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const helmet = page.getByRole('button', { name: /互动赛车头盔/ });
    const pass = page.getByText('维修区通行证已解锁', { exact: true });
    await helmet.waitFor();
    const click = async () => {
      const box = await helmet.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };

    for (let i = 0; i < 4; i++) await click();
    assert.equal(await pass.count(), 0);
    const box = await helmet.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 28, box.y + box.height / 2, { steps: 3 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
    await page.mouse.up();
    await click();
    assert.equal(await pass.count(), 0, 'drag clears the click streak');
    await page.waitForTimeout(1050);
    for (let i = 0; i < 4; i++) await click();
    assert.equal(await pass.count(), 0, 'paused click does not carry over');
    await click();
    await pass.waitFor();
    await page.waitForFunction(element => Number(getComputedStyle(element).opacity) > 0.95 &&
      Number(getComputedStyle(element.parentElement).opacity) > 0.95,
      await pass.elementHandle(), { timeout: 2400 });
    assert.equal(await pass.evaluate(el => getComputedStyle(el.parentElement).pointerEvents), 'none');
    await pass.waitFor({ state: 'detached', timeout: 4500 });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(1050);
    for (let i = 0; i < 4; i++) await click();
    const rest = await helmet.boundingBox();
    const centerX = rest.x + rest.width / 2;
    const centerY = rest.y + rest.height / 2;
    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    await page.mouse.move(centerX - 200, centerY, { steps: 3 });
    await page.mouse.up();
    await click();
    assert.equal(await pass.count(), 0, 'a drag released outside still interrupts the click streak in reduced motion');

    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      reducedMotion: 'no-preference'
    });
    await mobile.goto(base, { waitUntil: 'domcontentloaded' });
    const touchHelmet = mobile.getByRole('button', { name: /互动赛车头盔/ });
    await touchHelmet.waitFor();
    const mobilePass = mobile.getByText('维修区通行证已解锁', { exact: true });
    for (let i = 0; i < 5; i++) await touchHelmet.tap();
    await mobilePass.waitFor();
    assert.notEqual(await mobilePass.evaluate(el => getComputedStyle(el.parentElement).animationName), 'none');
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await mobilePass.waitFor({ state: 'detached', timeout: 4500 });
    await mobile.emulateMedia({ reducedMotion: 'reduce' });
    await touchHelmet.focus();
    for (let i = 0; i < 5; i++) await mobile.keyboard.press('Enter');
    await mobilePass.waitFor();
    console.log('PASS five clicks, drag cancellation, streak expiry, touch, keyboard, and reduced motion');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
