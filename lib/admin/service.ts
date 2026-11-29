// lib/admin/service.ts
// APEX Control 私人后台业务中枢 (聚合真实系统数据、用户、AI监控及 F1 调度)

import { defaultF1Service } from '@/providers/f1/service';
import { getStorageInfo, getCacheStore, getRateLimitStore } from '@/lib/storage';
import { BUILD_ID, BUILD_ENV, BUILD_TIMESTAMP } from '@/lib/build-info';
import { isSupabaseConfigured, isMockAuthAllowed, isValidUuid, AUTH_CONFIG } from '@/lib/auth/config';
import { mockAuthManager } from '@/lib/auth/mock';
import { providerConfiguration, readAIMonitor } from './ai-monitor';

export interface AdminOverview {
  health: {
    status: 'healthy' | 'degraded' | 'offline';

    storageConnected: boolean;
    storageProvider: string;
    checkedAt: string;
  };
  deployment: {
    buildId: string;
    environment: string;
    deployedAt: string;
    vercelEnv?: string;
  };
  f1: {
    season: string;
    lastSyncTime?: string;
    lastAttemptAt?: string;
    source?: string;
    upstreamSyncSuccess?: boolean;
    isStale?: boolean;
    syncCutoffDesc?: string;
    errorMessage?: string;
  };
}

export interface AdminUserItem {
  id: string;
  email: string;
  displayName?: string;
  avatarPath?: string;
  isVerified: boolean;
  provider: string;
  role: string;
  createdAt: string;
}

export interface AdminAIMetrics {
  totalRequests: number;
  rateLimitHits: number;
  estimatedTokens: number;
  provider: string;
  isConfigured: boolean;
  lastActiveTime?: string;
  model: string;
  monitoring: Awaited<ReturnType<typeof readAIMonitor>>;
  limits: { hourly: number; perMinute: number; requestTimeoutSeconds: number };
  historyStorageConfigured: boolean;
}


export async function getAdminOverview(): Promise<AdminOverview> {
  const season = getAdminF1Season();
  const storageInfo = getStorageInfo();
  const cache = getCacheStore();
  const [f1Result, storageResult] = await Promise.allSettled([
    defaultF1Service.getOverview(season),
    cache.getStrict ? cache.getStrict('stats:ai:last_request_time') : cache.get('stats:ai:last_request_time'),
  ]);
  const overview = f1Result.status === 'fulfilled' ? f1Result.value : null;
  const storageConnected = storageResult.status === 'fulfilled';
  const f1Available = overview && overview.dataSource !== 'unavailable';
  const healthy = f1Available && storageConnected && !overview.isStale && overview.dataSource !== 'lkg' && overview.upstreamSyncSuccess === true;

  return {
    health: {
      status: !f1Available ? 'offline' : healthy ? 'healthy' : 'degraded',

      storageConnected,
      storageProvider: storageInfo.detail || storageInfo.provider,
      checkedAt: new Date().toISOString()
    },
    deployment: {
      buildId: BUILD_ID,
      environment: BUILD_ENV,
      deployedAt: BUILD_TIMESTAMP,
      vercelEnv: process.env.VERCEL_ENV || BUILD_ENV
    },
    f1: {
      season: overview?.season || season,
      lastSyncTime: overview?.updatedAt,
      lastAttemptAt: overview?.syncStatus?.lastAttemptAt,
      source: overview?.dataSource,
      upstreamSyncSuccess: overview?.upstreamSyncSuccess,
      isStale: overview?.isStale,
      syncCutoffDesc: overview?.standingsCutoffDesc,
      errorMessage: !f1Available ? '赛事数据当前不可用' : overview?.upstreamSyncSuccess === false ? '最近上游同步未成功，请检查数据来源和更新时间' : overview?.isStale || overview?.dataSource === 'lkg' ? '当前使用历史快照，请核对更新时间' : undefined
    }
  };
}

export interface AdminUserQuery {
  page: number;
  search: string;
  verification: 'all' | 'verified' | 'pending';
}
const adminUsersPageSize = 20;

export async function getAdminUsers(query?: AdminUserQuery): Promise<{ total: number; users: AdminUserItem[]; hasNext?: boolean }> {
  const search = query?.search.trim().toLowerCase();
  const matches = (user: AdminUserItem) =>
    (!search || [user.id, user.email, user.displayName].some(value => value?.toLowerCase().includes(search))) &&
    (!query || query.verification === 'all' || user.isVerified === (query.verification === 'verified'));
  const offset = query ? (query.page - 1) * adminUsersPageSize : 0;
  if (isSupabaseConfigured() && AUTH_CONFIG.supabaseServiceRoleKey) {
    try {
      const { createClient } = await import('@supabase/supabase-js');
      const supabaseAdmin = createClient(AUTH_CONFIG.supabaseUrl, AUTH_CONFIG.supabaseServiceRoleKey);
      const readPage = async (page: number, perPage: number) => {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
        if (error || !Array.isArray(data?.users)) throw new Error('用户目录暂不可用');
        const ids = data.users.map(user => user.id);
        const profileMap = new Map<string, { display_name?: string; avatar_path?: string }>();
        if (ids.length) {
          const { data: profiles, error: profileError } = await supabaseAdmin
            .from('profiles').select('id, display_name, avatar_path').in('id', ids);
          if (profileError) throw new Error('用户资料暂不可用');
          for (const profile of profiles ?? []) profileMap.set(profile.id, profile);
        }
        const users = data.users.map(user => {
          const profile = profileMap.get(user.id);
          const displayName = [profile?.display_name, user.user_metadata?.full_name, user.user_metadata?.name]
            .find((value): value is string => typeof value === 'string' && value.trim().length > 0);
          return {
            id: user.id,
            email: user.email || '未绑定邮箱',
            displayName,
            avatarPath: profile?.avatar_path,
            isVerified: Boolean(user.email_confirmed_at),
            provider: (user.app_metadata?.provider as string) || (user.app_metadata?.providers?.[0] as string) || 'email',
            role: (AUTH_CONFIG.adminUserId && isValidUuid(AUTH_CONFIG.adminUserId) && user.id === AUTH_CONFIG.adminUserId) ? '专属管理员' : '普通用户',
            createdAt: user.created_at
          };
        });
        return { users, total: data.total };
      };
      if (query && !search && query.verification === 'all') {
        const page = await readPage(query.page, adminUsersPageSize);
        const total = page.total || (page.users.length ? offset + page.users.length : 0);
        return { ...page, total, hasNext: page.total ? offset + page.users.length < total : page.users.length === adminUsersPageSize };
      }
      const all = new Map<string, AdminUserItem>();
      const batchSize = 200;
      for (let page = 1; page <= 1000; page++) {
        const batch = await readPage(page, batchSize);
        const previousSize = all.size;
        for (const user of batch.users) all.set(user.id, user);
        if (batch.users.length < batchSize || (batch.total && all.size >= batch.total)) {
          const filtered = [...all.values()].filter(matches);
          return query
            ? { total: filtered.length, users: filtered.slice(offset, offset + adminUsersPageSize), hasNext: offset + adminUsersPageSize < filtered.length }
            : { total: filtered.length, users: filtered };
        }
        if (all.size === previousSize) break;
      }
      throw new Error('用户目录分页异常');
    } catch {
      throw new Error('用户目录暂不可用，请稍后重试');
    }
  }
  if (!isMockAuthAllowed()) throw new Error('用户管理服务未配置，暂不可用');
  const mockUsers = mockAuthManager.getAllUsers().map(user => ({
    id: user.id,
    email: user.email,
    isVerified: Boolean(user.email_confirmed_at),
    provider: user.app_metadata?.providers?.[0] || 'email',
    role: (AUTH_CONFIG.adminUserId && isValidUuid(AUTH_CONFIG.adminUserId) && user.id === AUTH_CONFIG.adminUserId) ? '专属管理员' : '普通用户',
    createdAt: user.created_at
  })).filter(matches);
  return query
    ? { total: mockUsers.length, users: mockUsers.slice(offset, offset + adminUsersPageSize), hasNext: offset + adminUsersPageSize < mockUsers.length }
    : { total: mockUsers.length, users: mockUsers };
}

export async function recordAIRateLimitHit(): Promise<void> {
  try {
    const cache = getCacheStore();
    if(cache.incrementCounters){await cache.incrementCounters({'stats:ai:rate_limit_hits':1});return;}
    const hits = (await cache.get<number>('stats:ai:rate_limit_hits')) || 0;
    await cache.set('stats:ai:rate_limit_hits', hits + 1);
  } catch (_) {}
}

export async function recordAIRequestStart(): Promise<void> {
  try {
    const cache = getCacheStore();
    if(cache.incrementCounters){await cache.incrementCounters({'stats:ai:total_requests':1},new Date().toISOString());return;}
    const total = (await cache.get<number>('stats:ai:total_requests')) || 0;
    await cache.set('stats:ai:total_requests', total + 1);
    await cache.set('stats:ai:last_request_time', new Date().toISOString());
  } catch (_) {}
}

export async function recordAITokenUsage(tokens: number): Promise<void> {
  try {
    if (tokens <= 0) return;
    const cache = getCacheStore();
    if(cache.incrementCounters){await cache.incrementCounters({'stats:ai:tokens_estimated':Math.ceil(tokens)});return;}
    const current = (await cache.get<number>('stats:ai:tokens_estimated')) || 0;
    await cache.set('stats:ai:tokens_estimated', current + tokens);
  } catch (_) {}
}

export async function getAdminAIMetrics(): Promise<AdminAIMetrics> {
  const cache = getCacheStore();
  const read = <T,>(key: string) => cache.getStrict ? cache.getStrict<T>(key) : cache.get<T>(key);
  const [total, rateLimitHits, tokenCount, lastActive, monitoring] = await Promise.all([
    read<number>('stats:ai:total_requests'),
    read<number>('stats:ai:rate_limit_hits'),
    read<number>('stats:ai:tokens_estimated'),
    read<string>('stats:ai:last_request_time'),
    readAIMonitor(),
  ]);
  if (!monitoring.available) throw new Error('AI 监控存储暂不可用');

  return {
    totalRequests: total ?? 0,
    rateLimitHits: rateLimitHits ?? 0,
    estimatedTokens: tokenCount ?? 0,
    ...providerConfiguration(),
    monitoring,
    limits: { hourly: 600, perMinute: 15, requestTimeoutSeconds: 25 },
    historyStorageConfigured: Boolean((process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) && (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN) && process.env.STORAGE_PROVIDER !== 'memory'),
    lastActiveTime: lastActive || undefined
  };
}

export type SyncOutcome = 'success' | 'partial' | 'snapshot' | 'failure';
export interface AdminSyncResult {
  success: boolean;
  outcome: SyncOutcome;
  message: string;
  cooldownRemaining?: number;
  details?: {
    feishuNotificationSuppressed: true;
    summary: Record<string, { success: boolean; source?: string; updatedAt?: string; reason?: string }>;
  };
}
export function getAdminF1Season(): string {
  return String(new Date().getUTCFullYear());
}

export async function executeAdminF1Sync(): Promise<AdminSyncResult> {
  try {
    const gate = await getRateLimitStore().checkRateLimit('admin:f1:sync', 1, 30);
    if (!gate.allowed) {
      const cooldownRemaining = Math.max(1, Math.ceil((gate.resetAt - Date.now()) / 1000));
      return { success: false, outcome: 'failure', message: '同步操作冷却中，请稍后重试', cooldownRemaining };
    }
    const season = getAdminF1Season();
    const operations = [
      ['calendar', () => defaultF1Service.getCalendarResult(season, true)],
      ['drivers', () => defaultF1Service.getDriverStandingsResult(season, true)],
      ['constructors', () => defaultF1Service.getConstructorStandingsResult(season, true)],
      ['lastResult', () => defaultF1Service.getLastRaceResultResult(season, true)]
    ] as const;

    const completed = await Promise.allSettled(operations.map(([, run]) => run()));
    await defaultF1Service.invalidateOverview(season);
    const summary = Object.fromEntries(
      completed.map((result, i) => [
        operations[i][0],
        result.status === 'fulfilled'
          ? { success: result.value.source === 'live', source: result.value.source, updatedAt: result.value.fetchedAt }
          : { success: false, reason: 'Sync failed' }
      ])
    );

    const results = Object.values(summary);
    const refreshed = results.filter(row => row.success).length;
    const outcome: SyncOutcome = refreshed === results.length ? 'success' : refreshed > 0 ? 'partial' :
      results.some(row => 'source' in row && (row.source === 'lkg' || row.source === 'cache')) ? 'snapshot' : 'failure';
    const messages: Record<SyncOutcome, string> = {
      success: '四项赛事数据均已同步',
      partial: '部分赛事数据已同步，请查看各项结果',
      snapshot: '上游同步未成功，继续使用已有快照',
      failure: '上游同步失败，本次没有可用赛事数据'
    };
    return {
      success: outcome === 'success' || outcome === 'partial',
      outcome,
      message: messages[outcome],
      details: {
        feishuNotificationSuppressed: true, // 严禁触发任何飞书提醒
        summary
      }
    };
  } catch (err: any) {
    return {
      success: false,
      outcome: 'failure',
      message: '执行数据同步时发生异常'
    };
  }
}
