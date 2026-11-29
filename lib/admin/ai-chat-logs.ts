import { isSupabaseConfigured, isProduction, AUTH_CONFIG } from '@/lib/auth/config';

export interface AIChatLogRecord {
  id: string;
  userId: string;
  userEmail: string;
  userDisplayName?: string;
  model: string;
  tokensEstimated: number;
  durationMs: number;
  outcome: 'success' | 'error' | 'timeout' | 'cancelled';
  createdAt: string;
}

export type RecordAIChatLogInput = Omit<AIChatLogRecord, 'id' | 'createdAt'>;

const memoryLogBuffer: AIChatLogRecord[] = [];

export function resetMemoryAIChatLogs() {
  memoryLogBuffer.length = 0;
}

export async function recordAIChatLog(input: RecordAIChatLogInput): Promise<void> {
  if (isSupabaseConfigured() && AUTH_CONFIG.supabaseServiceRoleKey) {
    try {
      const { createClient } = await import('@supabase/supabase-js');
      const supabaseAdmin = createClient(AUTH_CONFIG.supabaseUrl, AUTH_CONFIG.supabaseServiceRoleKey);
      const { error } = await supabaseAdmin.from('ai_chat_logs').insert({
        user_id: input.userId,
        user_email: input.userEmail,
        user_display_name: input.userDisplayName || null,
        messages: [],
        model: input.model,
        tokens_estimated: input.tokensEstimated,
        duration_ms: input.durationMs,
        outcome: input.outcome
      });
      if (error) console.warn('[AI Audit Log] Supabase insert failed:', error.code);
    } catch {
      console.warn('[AI Audit Log] Supabase connection failed');
    }
    return;
  }

  if (isProduction()) return;
  memoryLogBuffer.unshift({
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    userId: input.userId,
    userEmail: input.userEmail,
    userDisplayName: input.userDisplayName,
    model: input.model,
    tokensEstimated: input.tokensEstimated,
    durationMs: input.durationMs,
    outcome: input.outcome
  });
  if (memoryLogBuffer.length > 100) memoryLogBuffer.pop();
}

export async function getAdminAIChatLogs(params: {
  userId?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ total: number; logs: AIChatLogRecord[] }> {
  const limit = Math.min(Math.max(1, params.limit || 50), 200);
  const offset = Math.max(0, params.offset || 0);

  if (isSupabaseConfigured() && AUTH_CONFIG.supabaseServiceRoleKey) {
    const { createClient } = await import('@supabase/supabase-js');
    const supabaseAdmin = createClient(AUTH_CONFIG.supabaseUrl, AUTH_CONFIG.supabaseServiceRoleKey);
    let query = supabaseAdmin
      .from('ai_chat_logs')
      .select('id,user_id,user_email,user_display_name,model,tokens_estimated,duration_ms,outcome,created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });
    if (params.userId) query = query.eq('user_id', params.userId);

    const { data, count, error } = await query.range(offset, offset + limit - 1);
    if (error || !Array.isArray(data) || count === null) throw new Error('AI 请求记录存储暂不可用');
    const logs: AIChatLogRecord[] = data.map(row => ({
      id: row.id,
      userId: row.user_id,
      userEmail: row.user_email || '未绑定邮箱',
      userDisplayName: row.user_display_name || undefined,
      model: row.model || '未知',
      tokensEstimated: row.tokens_estimated ?? 0,
      durationMs: row.duration_ms ?? 0,
      outcome: row.outcome,
      createdAt: row.created_at
    }));
    return { total: count, logs };
  }

  if (isProduction()) throw new Error('AI 请求记录存储未配置');
  const filtered = params.userId ? memoryLogBuffer.filter(log => log.userId === params.userId) : memoryLogBuffer;
  return { total: filtered.length, logs: filtered.slice(offset, offset + limit) };
}
