// Local real-browser acceptance. No real login, messages, or AI requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.QA_BASE_URL||'http://127.0.0.1:3100';
if(!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base))throw Error('Localhost required');
const out=process.env.QA_ARTIFACT_DIR||path.join(require('node:os').tmpdir(),'apex-wallpaper');fs.mkdirSync(out,{recursive:true});
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true}); try {
  const c=await b.newContext({viewport:{width:1440,height:1000}}),p=await c.newPage(),errors=[],requests=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(r.url().includes('/wallpapers/'))requests.push(r.url());});
  await p.goto(base+'/login');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(()=>document.activeElement?.classList.contains('skip-link')),true);
  const toggle=p.getByRole('button',{name:'壁纸背景',exact:true}),forest=p.locator('.site-wallpaper');
  const fog=p.locator('.forest-mist');
  await fog.waitFor();
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  assert.equal(await forest.evaluate(e=>getComputedStyle(e).pointerEvents),'none');
  const layout=()=>p.locator('main').evaluate(e=>e.innerText);
  const on=await layout();
  await toggle.click();
  await forest.waitFor({state:'detached'});
  assert.equal(await layout(),on,'wallpaper toggle preserves layout content');
  assert.equal(await p.locator('body').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(16, 19, 24)');
  await p.reload();
  await p.waitForFunction(()=>!document.querySelector('.wallpaper-toggle').disabled);
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  await toggle.click();
  await fog.waitFor();
  const initial=await fog.evaluate(e=>getComputedStyle(e).transform);
  await p.waitForFunction(transform=>getComputedStyle(document.querySelector('.forest-mist')).transform!==transform,initial);
  const fixed=await forest.boundingBox();
  await fog.evaluate(e=>e.dataset.identity='preserved');
  const beforeRequests=requests.length;
  await p.locator('.nav-link[href="/drivers"]').click();
  await p.waitForURL('**/drivers');
  assert.equal(await fog.getAttribute('data-identity'),'preserved','navigation preserves the animation');
  assert.equal(requests.length,beforeRequests,'navigation does not download a second wallpaper');
  const visibility=hidden=>p.evaluate(value=>{
    Object.defineProperty(document,'hidden',{configurable:true,value});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await visibility(true);
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('.forest-mist')).animationPlayState==='paused');
  await visibility(false);
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('.forest-mist')).animationPlayState==='running');
  await p.evaluate(()=>scrollTo(0,600));
  assert.deepEqual(await forest.boundingBox(),fixed);
  await c.close();

  for (const mode of ['reduced','saved-off','failed-image','save-data']) {
    const context=await b.newContext({reducedMotion:mode==='reduced'?'reduce':'no-preference'});
    if(mode==='saved-off')await context.addInitScript(()=>localStorage.setItem('apex:wallpaper','off'));
    if(mode==='save-data')await context.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:Object.assign(new EventTarget(),{saveData:true,effectiveType:'4g'})}));
    if(mode==='failed-image')await context.route('**/wallpapers/*.webp',r=>r.abort());
    const page=await context.newPage(),wallpaperRequests=[];
    page.on('request',r=>{if(r.url().includes('/wallpapers/'))wallpaperRequests.push(r.url());});
    await page.goto(base+'/login');
    await page.waitForFunction(()=>!document.querySelector('.wallpaper-toggle').disabled);
    if(mode==='saved-off'){
      assert.equal(await page.locator('.site-wallpaper').count(),0);
      assert.equal(wallpaperRequests.length,0);
    }else{
      const poster=page.locator('.wallpaper-poster');
      await poster.waitFor();
      if(mode!=='failed-image')await poster.evaluate(img=>img.decode());
      await page.waitForTimeout(900);
      assert.equal(await page.locator('.forest-motion').count(),0);
      if(mode==='failed-image')assert.equal(await page.locator('.site-wallpaper').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(16, 19, 24)');
    }
    await context.close();
  }
 for(const width of [390,768,1440]){
  const context=await b.newContext({viewport:{width,height:1000}}),page=await context.newPage();
  await page.goto(base+'/',{timeout:90000});await page.locator('.race-cover').waitFor({timeout:60000});
  await page.waitForFunction(()=>document.documentElement.dataset.wallpaper==='on');
  const cover=page.locator('.race-cover');const material=await cover.evaluate(e=>({bg:getComputedStyle(e).backgroundColor,ink:getComputedStyle(e).color,filter:getComputedStyle(e).backdropFilter}));
  assert.equal(material.bg,'rgba(0, 0, 0, 0)','home hero is colorless transparent');assert.equal(material.ink,'rgb(245, 247, 250)','transparent hero retains readable text');assert.match(material.filter,/blur\(/);assert.match(material.filter,/brightness\(0.42\)/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:path.join(out,'home-glass-'+width+'.png'),fullPage:true});
  await page.locator('.site-footer').evaluate(e=>e.scrollIntoView({behavior:'instant',block:'end'}));await page.waitForTimeout(250);await page.screenshot({path:path.join(out,'footer-glass-'+width+'.png')});
  await context.close();
 }
 const ai=await b.newContext();
 await ai.route('**/api/auth/session',r=>r.fulfill({json:{user:{id:'wallpaper-test',email:'wallpaper@example.invalid'},session:null}}));
 await ai.route('**/api/profile',r=>r.fulfill({json:{profile:{id:'wallpaper-test',display_name:'本地背景验收',avatar_url:null,favorite_team_ids:[]}}}));
 await ai.route('**/api/ai/conversations*',r=>r.fulfill({json:{conversations:[]}}));
 const aiPage=await ai.newPage();
 for(const width of [320,390,767,768,1100,1440]){
  await aiPage.setViewportSize({width,height:844});await aiPage.goto(base+'/ai');
  await aiPage.getByRole('textbox',{name:'向 tikeai 提问',exact:true}).fill('本地点击区域验收，不发送');
  const send=await aiPage.getByRole('button',{name:'发送',exact:true}).boundingBox(),control=await aiPage.getByRole('button',{name:'壁纸背景',exact:true}).boundingBox();
  assert.ok(!(send.x<control.x+control.width&&send.x+send.width>control.x&&send.y<control.y+control.height&&send.y+send.height>control.y),'wallpaper toggle must not overlap AI send/stop target at '+width);
  if(width===767){await aiPage.getByRole('button',{name:'切换导航菜单',exact:true}).click();const menu=await aiPage.getByRole('dialog',{name:'网站导航',exact:true}).boundingBox();assert.ok(menu.height>700,'tablet menu remains viewport-fixed');await aiPage.keyboard.press('Escape');}
 }
 await ai.close();
 assert.deepEqual(errors,[]);
 console.log('PASS wallpaper: persistent toggle, motion and visibility, failed image, reduced motion, data saver, navigation, glass readability and mobile controls');
}finally{await b.close();}})().catch(e=>{console.error(e);process.exit(1)});
