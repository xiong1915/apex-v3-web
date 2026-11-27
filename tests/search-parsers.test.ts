import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSogouHtml } from '../lib/search/sogou';
import { parseBingHtml } from '../lib/search/bing';
import { parseSo360Html } from '../lib/search/so360';
import { filterAndRankCandidates } from '../lib/search/filter';
import { defaultAIOrchestrator } from '../lib/ai/orchestrator';

test('parseSogouHtml extracts modern React SSR cards with &url= targets and skips ads/video noise', () => {
  const html = `
    <div id="ad_result_ams_mix_async_1" class="reactResult" ams-vrid="11049001">
      <a href="https://ad.example.com/ad">Sponsored</a>
    </div>
    <div reactSSR="1" class="reactResult" id="sogou_vr_30010588_2">
      <style>.tmp{color:red}</style>
      <a href="./id=1/tc?pcurl=http%3A%2F%2Fwww.sogou.com%2F&amp;url=https%3A%2F%2Fwww.news.cn%2Fsports%2F20261123%2Fabc%2Fc.html">
        <span>看完整视频 00:41</span>
      </a>
      <a href="./id=1/tc?pcurl=https%3A%2F%2Fwww.news.cn%2Fsports%2F20261123%2Fabc%2Fc.html&amp;url=https%3A%2F%2Fwww.news.cn%2Fsports%2F20261123%2Fabc%2Fc.html">
        <h3>F1拉斯维加斯大奖赛：拉塞尔或维斯塔潘夺冠战报</h3>
      </a>
      <div>2026年11月23日 F1拉斯维加斯大奖赛正赛落幕，本站比赛上演精彩超车。</div>
    </div>
  `;
  const results = parseSogouHtml(html);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://www.news.cn/sports/20261123/abc/c.html');
  assert.match(results[0].title, /F1拉斯维加斯大奖赛/);
  assert.ok(!results[0].title.includes('看完整视频'));
  assert.ok(!results[0].snippet.includes('color:red'));
});

test('parseSogouHtml injects instant weather card telemetry onto top weather result', () => {
  const html = `
    <div class="vrResult">
      <div class="weather210208-wrap"><style>.w{display:block}</style>北京 今天 晴 7℃ / -3℃ 北风2级 空气良</div>
    </div>
    <div reactSSR="1" class="reactResult">
      <a href="./id=2/tc?url=https%3A%2F%2Fbj.weather.com.cn%2Fsygdt%2F07%2F4738326.shtml">
        <h3>今天白天本市以晴为主</h3>
      </a>
      <div>最高气温7摄氏度，夜间气温零下3度。</div>
    </div>
  `;
  const results = parseSogouHtml(html);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://bj.weather.com.cn/sygdt/07/4738326.shtml');
  assert.match(results[0].snippet, /\[即时天气卡片\].*7℃/);
});

test('parseBingHtml handles nested <li> tags inside b_algo and decodes u=a1 redirect URLs', () => {
  const target = 'https://www.formula1.com/en/latest/article/vegas-gp-report.123';
  const encoded = 'a1' + Buffer.from(target, 'utf8').toString('base64url');
  const html = `
    <ol id="b_results">
      <li class="b_algo">
        <h2><a href="https://www.bing.com/ck/a?!&&u=${encoded}">F1 Las Vegas GP 2026 Report</a></h2>
        <div class="b_caption">
          <div class="b_factrow"><ul><li>Lap count: 50</li></ul></div>
          <p>Full race summary from Las Vegas Strip Circuit.</p>
        </div>
      </li>
    </ol>
  `;
  const results = parseBingHtml(html);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, target);
  assert.equal(results[0].snippet, 'Full race summary from Las Vegas Strip Circuit.');
});

test('parseSo360Html extracts clean data-mdurl links and excludes ads/styles', () => {
  const html = `
    <li class="res-list"><style>.ad{}</style><div class="mohe-ai_qa_ads_online">Ad</div></li>
    <li class="res-list" data-result-type="normal">
      <h3 class="res-title"><a href="https://www.so.com/link?m=xyz" data-mdurl="https://tv.cctv.com/2026/11/23/race.shtml">[F1] 维斯塔潘获得拉斯维加斯大奖赛冠军</a></h3>
      <p class="res-desc">2026年11月23日，F1拉斯维加斯大奖赛正赛结束。</p>
    </li>
  `;
  const results = parseSo360Html(html);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://tv.cctv.com/2026/11/23/race.shtml');
  assert.match(results[0].snippet, /拉斯维加斯大奖赛/);
});

test('filterAndRankCandidates keeps undated current-year news while rejecting wrong historical years', () => {
  const currYear = String(new Date().getUTCFullYear());
  const prevYear = String(Number(currYear) - 1);
  const candidates = [
    {
      title: '拉斯维加斯大奖赛正赛冠军战报',
      snippet: 'F1拉斯维加斯站正赛刚刚结束，维斯塔潘拿下分站冠军。',
      url: 'https://www.news.cn/sports/vegas-gp.html',
      source: '搜狗搜索'
    },
    {
      title: `${prevYear} 拉斯维加斯大奖赛正赛回顾`,
      snippet: `${prevYear}年F1拉斯维加斯大奖赛历史回顾。`,
      url: `https://www.news.cn/sports/${prevYear}/vegas.html`,
      source: '搜狗搜索'
    }
  ];

  const ranked = filterAndRankCandidates(candidates, {
    query: `F1 ${currYear} 拉斯维加斯大奖赛 冠军`,
    season: currYear,
    meetingName: '拉斯维加斯'
  });

  assert.equal(ranked.length, 1);
  assert.match(ranked[0].title, /拉斯维加斯大奖赛正赛冠军战报/);
});

test('orchestrator triggers search for real-time general queries and keeps canonical fast tables search-free', () => {
  assert.equal(defaultAIOrchestrator.classifyIntent('北京今天天气怎么样'), 'GENERAL');
  assert.equal(defaultAIOrchestrator.isSearchNeeded('北京今天天气怎么样', 'GENERAL'), true);
  assert.equal(defaultAIOrchestrator.classifyIntent('2026年NBA总冠军是谁'), 'GENERAL');
  assert.equal(defaultAIOrchestrator.isSearchNeeded('当前车手积分榜前三名', 'F1_FACTUAL'), false);
});
