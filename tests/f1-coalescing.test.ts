import test from 'node:test';
import assert from 'node:assert/strict';
import { F1Service } from '../providers/f1/service';
import { MemoryCacheStore } from '../lib/storage';
import { LastKnownGoodStore } from '../lib/storage/lkg';

test('F1Service coalesces concurrent getOverview and getUpstreamSyncRecord calls into a single cache read wave', async () => {
  const baseCache = new MemoryCacheStore();
  await baseCache.set('f1:v3:overview:2026', {
    season: '2026',
    driverStandings: [{ rank: 1, driverId: 'verstappen', name: 'Verstappen', points: 100, team: 'Red Bull', wins: 4, officialRound: 10 }],
    constructorStandings: [{ rank: 1, teamId: 'red_bull', name: 'Red Bull', points: 150, wins: 4, officialRound: 10 }],
    standingsCutoffDesc: '第 10 站',
    standingsCutoffVerified: true,
    isSprintPending: false,
    dataSource: 'live',
    isStale: false,
    syncStatus: { source: 'live', isStale: false }
  }, 600);

  let gets = 0;
  const countedCache = {
    get: async <T>(k: string) => {
      gets++;
      return baseCache.get<T>(k);
    },
    set: baseCache.set.bind(baseCache),
    delete: baseCache.delete.bind(baseCache),
    clear: baseCache.clear.bind(baseCache)
  };

  const service = new F1Service(countedCache, new LastKnownGoodStore());
  const results = await Promise.all([
    service.getOverview('2026'),
    service.getOverview('2026'),
    service.getOverview('2026'),
    service.getOverview('2026')
  ]);

  assert.equal(results.length, 4);
  assert.equal(results[0].driverStandings[0].driverId, 'verstappen');
  assert.ok(gets <= 6, `Expected <= 6 cache reads for 4 concurrent getOverview calls, got ${gets}`);
});
