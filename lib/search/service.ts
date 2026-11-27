// lib/search/service.ts
// 统一搜索聚合协调器：主渠道并发竞速 (Tavily / Sogou / So360 / Bing) -> 相关性筛选 -> 限时正文抓取

import { SearchProvider, SearchResponse, SearchResultItem } from './types';
import { SogouSearchProvider } from './sogou';
import { So360SearchProvider } from './so360';
import { BingSearchProvider } from './bing';
import { GdeltSearchProvider } from './gdelt';
import { RssSearchProvider } from './rss';
import { TavilySearchProvider } from './tavily';
import { filterAndRankCandidates, FilterContext } from './filter';
import { fetchArticleContent } from './content_fetcher';
import { defaultCache } from '../cache/memory';

export class SearchService {
  private sogou = new SogouSearchProvider();
  private so360 = new So360SearchProvider();
  private bing = new BingSearchProvider();
  private gdelt = new GdeltSearchProvider();
  private rss = new RssSearchProvider();
  private tavily = new TavilySearchProvider();

  private createAbortError(): Error {
    const err = new Error('Search aborted');
    err.name = 'AbortError';
    return err;
  }

  private async runProviderBatch(
    providers: SearchProvider[],
    query: string,
    filterCtx: FilterContext,
    signal?: AbortSignal
  ): Promise<{ qualified: SearchResultItem[]; providersUsed: string[] }> {
    const settled = await Promise.allSettled(
      providers.map(async (provider) => {
        const res = await provider.search(query, signal);
        return { providerId: provider.id, res };
      })
    );

    if (signal?.aborted) {
      throw this.createAbortError();
    }

    const rawCandidates: SearchResultItem[] = [];
    const providersUsed: string[] = [];

    for (const entry of settled) {
      if (entry.status !== 'fulfilled') continue;
      const { providerId, res } = entry.value;
      if (res.success && res.results?.length > 0) {
        providersUsed.push(providerId);
        rawCandidates.push(...res.results);
      }
    }

    const qualified = filterAndRankCandidates(rawCandidates, filterCtx);
    return { qualified, providersUsed };
  }

  async search(query: string, context?: FilterContext, signal?: AbortSignal): Promise<SearchResponse> {
    if (signal?.aborted) {
      throw this.createAbortError();
    }

    const cleanQ = (query || '').trim();
    if (!cleanQ) {
      return { success: false, results: [], provider: 'none', reason: 'empty_query' };
    }

    const filterCtx: FilterContext = context || { query: cleanQ };
    const cacheKey = `search:v2:${cleanQ.toLowerCase()}:${filterCtx.isOfficialOnly ? 'off' : 'all'}:${filterCtx.season || ''}:${filterCtx.round || ''}:${filterCtx.meetingName || ''}:${filterCtx.query.toLowerCase()}`;
    const cached = await defaultCache.get<SearchResponse>(cacheKey);
    if (cached) return cached;

    // 第一波：快速网页引擎并发搜索 (~1-3.5s)
    const primaryProviders: SearchProvider[] = [
      ...(process.env.TAVILY_API_KEY ? [this.tavily] : []),
      this.sogou,
      this.so360,
      this.bing
    ];

    let { qualified, providersUsed } = await this.runProviderBatch(primaryProviders, cleanQ, filterCtx, signal);

    // 第二波：仅当主网页搜索全部未命中合格候选时，并发触发国际新闻/RSS兜底
    if (qualified.length === 0) {
      const secondaryProviders: SearchProvider[] = [this.gdelt, this.rss];
      const fallback = await this.runProviderBatch(secondaryProviders, cleanQ, filterCtx, signal);
      qualified = fallback.qualified;
      providersUsed = fallback.providersUsed;
    }

    if (qualified.length === 0) {
      return {
        success: false,
        results: [],
        provider: 'none',
        reason: 'all_sources_exhausted'
      };
    }

    // 对前 3 篇最相关结果并发限时正文抓取 (2.5s 内尽力提取原文/表格，超时则保留精准摘要)
    const topCandidates = qualified.slice(0, 3);
    const enrichedResults: SearchResultItem[] = await Promise.all(
      topCandidates.map(async (item) => {
        if (!item.url || !item.url.startsWith('http')) return { ...item, hasFullText: false };

        try {
          const fetched = await fetchArticleContent(item.url, { timeoutMs: 2500, signal });
          if (fetched.success && fetched.content && fetched.content.length > 40) {
            return {
              ...item,
              url: fetched.url,
              isOfficial: fetched.isOfficial,
              sourceType: fetched.sourceType,
              snippet: item.snippet?.includes('[即时')
                ? `${item.snippet}\n${fetched.content.slice(0, 300)}`
                : fetched.content.slice(0, 400),
              content: fetched.content,
              hasFullText: true,
              title: fetched.title || item.title
            };
          }
        } catch {}

        return { ...item, hasFullText: false };
      })
    );

    if (signal?.aborted) {
      throw this.createAbortError();
    }

    // 保留全部合格结果（优先已取正文或高分摘要）
    const ranked = filterAndRankCandidates(
      enrichedResults.map(r => ({
        ...r,
        snippet: r.hasFullText && r.content ? `${r.snippet}\n${r.content.slice(0, 600)}` : r.snippet
      })),
      filterCtx
    );

    const finalResults = (ranked.length > 0 ? ranked : enrichedResults).map(item => {
      const original = enrichedResults.find(e => e.url === item.url);
      return original?.hasFullText ? { ...item, content: original.content, hasFullText: true } : { ...item, hasFullText: false };
    });

    const hasAnyFullText = finalResults.some(r => r.hasFullText);
    const response: SearchResponse = {
      success: true,
      results: finalResults,
      provider: providersUsed.join('+') || 'web'
    };

    await defaultCache.set(cacheKey, response, hasAnyFullText ? 300 : 180);
    return response;
  }
}

export const defaultSearchService = new SearchService();
