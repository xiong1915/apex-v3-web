// Test the hero on an isolated local build with real pointer events.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.QA_BASE_URL || 'http://127.0.0.1:3100';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Localhost required');

const diagonal = Math.SQRT1_2;
const directions = [[1,0],[0,1],[-1,0],[0,-1],[diagonal,diagonal],[-diagonal,diagonal],[-diagonal,-diagonal],[diagonal,-diagonal]];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [width, mobile] of [[1440,false],[390,true],[320,true]]) {
      const page = await browser.newPage({ viewport: { width, height: 950 }, isMobile: mobile, hasTouch: mobile });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base + '/', { timeout: 90000 });
      const helmet = page.getByRole('button', { name: /互动赛车头盔/ });
      await helmet.locator('img').evaluate(img => img.decode());
      await helmet.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const touch = mobile ? await page.context().newCDPSession(page) : null;
      const displacement = () => helmet.evaluate(el => {
        const m = new DOMMatrix(getComputedStyle(el).transform);
        return [m.m41, m.m42];
      });
      const radii = [];
      for (const [dx, dy] of directions) {
        const box = await page.locator('.race-interaction-slot').boundingBox();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        const distance = width === 320 ? 142 : 170;
        const target = { x: x + dx * distance, y: y + dy * distance };
        if (touch) {
          await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{x,y}] });
          await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [target] });
        } else {
          await page.mouse.move(x,y);
          await page.mouse.down();
          await page.mouse.move(target.x,target.y,{ steps: 5 });
        }
        await page.waitForTimeout(320);
        const movement = await displacement();
        const radius = Math.hypot(...movement);
        assert.ok(radius >= (width===1440 ? 78 : width===390 ? 53 : 30), 'usable drag at ' + width + ': ' + JSON.stringify({dx,dy,movement}));
        assert.ok((dx*movement[0]+dy*movement[1])/radius > .995, 'movement follows the pointer angle');
        radii.push(radius);
        const moved = await helmet.boundingBox(), panel = await page.locator('.race-cover-visual').boundingBox();
        assert.ok(moved.x >= panel.x-1 && moved.y >= panel.y-1 && moved.x+moved.width <= panel.x+panel.width+1 && moved.y+moved.height <= panel.y+panel.height+1, 'bounded by the circuit panel');
        if (touch) await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        else { await page.mouse.up(); await page.mouse.move(0,0); }
        if(dx===1&&!dy)await page.waitForFunction(()=>new DOMMatrix(getComputedStyle(document.querySelector('[data-helmet]')).transform).m41 < -6, null, { timeout: 1100 });
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-helmet]')).transform==='none', null, { timeout: 3200 });
      }
      assert.ok(Math.max(...radii)-Math.min(...radii)<3, 'all eight directions share a radius: '+JSON.stringify(radii));
      if (touch) {
        const panel = await page.locator('.race-cover-visual').boundingBox();
        const before = await page.evaluate(()=>scrollY);
        const x = panel.x+12, y = Math.min(panel.y+245, 650);
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-125}]});
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.waitForFunction(value=>scrollY>value+30,before);
        await touch.detach();
      } else {
        await helmet.focus();
        await page.keyboard.press('ArrowUp');
        await page.waitForFunction(()=>new DOMMatrix(getComputedStyle(document.querySelector('[data-helmet]')).transform).m42 < -8);
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.keyboard.press('Enter');
        assert.equal(await helmet.evaluate(e=>getComputedStyle(e).transform),'none');
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({width,radii:radii.map(Math.round),input:mobile?'touch':'mouse'}));
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

