import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { getOffseasonDaysRemaining, getOffseasonPreview } from '../lib/f1/offseason';
import { RaceCover } from '../components/race-cover';
import { F1Service } from '../providers/f1/service';
import type { CacheStore } from '../lib/storage/interfaces';
import type { LastKnownGoodStore } from '../lib/storage/lkg';
import type { F1Meeting, F1Overview } from '../lib/f1/types';

test('getOffseasonDaysRemaining calculates Beijing calendar days accurately', () => {
  // 2026-12-22 22:00 UTC+8 -> 2027-02-24 is 64 days away, 2027-03-12 is 80 days away
  const dec22 = Date.parse('2026-12-22T14:00:00Z');
  assert.equal(getOffseasonDaysRemaining('2027-02-24', dec22), 64);
  assert.equal(getOffseasonDaysRemaining('2027-03-12', dec22), 80);

  // On target date itself -> 0 days
  const feb24 = Date.parse('2027-02-24T04:00:00Z');
  assert.equal(getOffseasonDaysRemaining('2027-02-24', feb24), 0);
});

test('getOffseasonPreview activates during 2026->2027 off-season and retires after 2027 opener', () => {
  const dec22 = Date.parse('2026-12-22T14:00:00Z');
  const preview = getOffseasonPreview('2026', dec22);
  assert.ok(preview);
  assert.equal(preview.nextSeason, '2027');
  assert.equal(preview.totalRounds, 24);
  assert.equal(preview.sprintCount, 10);
  assert.equal(preview.daysToTesting, 64);
  assert.equal(preview.daysToOpener, 80);
  assert.equal(preview.testingActive, false);
  assert.equal(preview.testingFinished, false);
  assert.equal(preview.upcomingPreviews.length, 3);

  // During Bahrain winter testing (2027-02-25)
  const duringTest = getOffseasonPreview('2026', Date.parse('2027-02-25T08:00:00Z'));
  assert.ok(duringTest);
  assert.equal(duringTest.testingActive, true);
  assert.equal(duringTest.testingFinished, false);

  // After 2027 opener weekend (2027-03-16) -> null
  assert.equal(getOffseasonPreview('2026', Date.parse('2027-03-16T00:00:00Z')), null);
  // Historical seasons -> null
  assert.equal(getOffseasonPreview('2025', dec22), null);
});

test('RaceCover renders off-season milestones and champions without stale upcoming labels', () => {
  const nowMs = Date.parse('2026-12-22T14:00:00Z');
  const overview = {
    season: '2026',
    totalRounds: 23,
    currentMeeting: {
      round: 23,
      season: '2026',
      name: 'Abu Dhabi Grand Prix',
      nameZh: '阿布扎比大奖赛',
      circuitId: 'yas_marina',
      circuitName: '亚斯码头赛道',
      locality: '阿布扎比',
      country: '阿联酋',
      raceStartUTC: '2026-12-06T13:00:00Z',
      isSprintWeekend: false,
      sessions: []
    },
    nextSession: { session: null, status: 'FINISHED', targetUtcMs: null, targetIso: null },
    dataSource: 'cache',
    updatedAt: '2026-12-22T11:34:00Z'
  } as unknown as F1Overview;

  const html = renderToStaticMarkup(
    <RaceCover
      overview={overview}
      seasonEnded
      serverTimeMs={nowMs}
      offseason={getOffseasonPreview('2026', nowMs)}
      champions={{
        driver: { name: '基米·安东内利', team: '梅赛德斯车队 (Mercedes-AMG)', points: 442, wins: 10, href: '/drivers/antonelli' },
        team: { name: '梅赛德斯车队', points: 736, wins: 13, href: '/teams/mercedes' },
        finaleWinner: { raceName: '阿布扎比大奖赛', name: '马克斯·维斯塔潘', team: '红牛车队', href: '/races/23?season=2026' }
      }}
    />
  );

  assert.match(html, /休赛期 · 赛季回顾/);
  assert.match(html, /本赛季赛程已结束/);
  assert.match(html, /2027 巴林季前冬测/);
  assert.match(html, /巴林大奖赛（揭幕战）/);
  assert.match(html, /基米·安东内利/);
  assert.match(html, /梅赛德斯车队/);
  assert.doesNotMatch(html, /距离开赛/);
});

test('F1Service.getRaceCover falls back to completed previous season on New Year rollover when new season calendar is empty', async () => {
  const store = new Map<string, any>();
  const cache: CacheStore = {
    async get<T>(k: string) { return (store.get(k) ?? null) as T | null; },
    async set<T>(k: string, v: T) { store.set(k, v); },
    async delete(k: string) { store.delete(k); }
  };
  const lkg = {
    async get() { return { available: false, isStale: true }; },
    async save() {}
  } as unknown as LastKnownGoodStore;

  const meeting2026: F1Meeting = {
    meetingId: '2026-yas_marina',
    round: 23,
    season: '2026',
    name: 'Abu Dhabi Grand Prix',
    nameZh: '阿布扎比大奖赛',
    country: '阿联酋',
    locality: '阿布扎比',
    circuitId: 'yas_marina',
    circuitName: '亚斯码头赛道',
    raceStartUTC: '2026-12-06T13:00:00Z',
    isSprintWeekend: false,
    sessions: []
  };

  store.set('f1:v3:calendar:2027', { dataCacheVersion: 1, result: { data: [], source: 'unavailable', isStale: true } });
  store.set('f1:v3:calendar:2026', { dataCacheVersion: 1, result: { data: [meeting2026], source: 'cache', fetchedAt: '2026-12-22T10:00:00Z', isStale: false } });

  const service = new F1Service(cache, lkg);
  const cover = await service.getRaceCover(undefined, new Date('2027-01-02T08:00:00Z'));
  assert.equal(cover.season, '2026');
  assert.equal(cover.currentMeeting.round, 23);
  assert.equal(cover.nextSession.status, 'FINISHED');
});
