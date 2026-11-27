// lib/search/bing.ts
// 真实高可用实时网页搜索引擎 — 修复 nested <li> 截断与重定向 u=a1 解码

import { SearchProvider, SearchResponse, SearchResultItem } from './types';

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&ensp;/g, ' ')
    .replace(/&emsp;/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#183;/g, '·')
    .replace(/&middot;/g, '·')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBingHtml(html: string): SearchResultItem[] {
  if (!html) return [];

  // 用起始边界切分 <li class="b_algo"，避免内部嵌套 <li> 导致提前截断
  const blocks = html.split(/(?=<li\b[^>]*class=["'][^"']*\bb_algo\b)/i).slice(1, 10);
  const results: SearchResultItem[] = [];
  const seenUrls = new Set<string>();

  for (const rawBlock of blocks) {
    const blockContent = rawBlock.split(/<\/ol>|<li\b[^>]*class=["'][^"']*\bb_/i)[0] || rawBlock;
    const cleaned = blockContent
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ');

    const titleMatch = cleaned.match(/<h2[^>]*>\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*<\/h2>/i);
    if (!titleMatch) continue;

    let rawUrl = decodeHtmlEntities(titleMatch[1].trim());
    try {
      const parsed = new URL(rawUrl, 'https://www.bing.com');
      if (parsed.pathname === '/ck/a') {
        const encoded = parsed.searchParams.get('u');
        if (encoded?.startsWith('a1')) {
          rawUrl = Buffer.from(encoded.slice(2), 'base64url').toString('utf8');
        }
      }
    } catch {
      continue;
    }

    if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || seenUrls.has(rawUrl)) continue;
    if (/^https?:\/\/(www\.)?(sina|sohu|163|qq|baidu|bing)\.com(\.cn)?\/?$/i.test(rawUrl)) continue;

    const rawTitle = decodeHtmlEntities(titleMatch[2]);
    if (!rawTitle || rawTitle.length < 2) continue;

    const snippetMatch =
      cleaned.match(/<div[^>]*class=["'][^"']*b_caption[^"']*["'][^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
      cleaned.match(/<p[^>]*class=["'][^"']*b_lineclamp[^"']*["'][^>]*>([\s\S]*?)<\/p>/i) ||
      cleaned.match(/<p[^>]*>([\s\S]*?)<\/p>/i);

    const rawSnippet = snippetMatch ? decodeHtmlEntities(snippetMatch[1]) : rawTitle;

    seenUrls.add(rawUrl);
    results.push({
      title: rawTitle,
      url: rawUrl,
      snippet: (rawSnippet || rawTitle).slice(0, 320),
      source: 'Bing'
    });

    if (results.length >= 6) break;
  }

  return results;
}

export class BingSearchProvider implements SearchProvider {
  readonly id = 'bing';
  readonly name = 'Bing Web Search';

  async search(query: string, signal?: AbortSignal): Promise<SearchResponse> {
    const q = (query || '').trim();
    if (!q) {
      return { success: false, results: [], provider: this.id, reason: 'empty_query' };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    try {
      const url = `https://www.bing.com/search?q=${encodeURIComponent(q)}&ensearch=0`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
        },
        signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
      });

      if (!res.ok) {
        return { success: false, results: [], provider: this.id, reason: `http_${res.status}` };
      }

      const html = await res.text();
      const results = parseBingHtml(html);

      return {
        success: results.length > 0,
        results,
        provider: this.id,
        reason: results.length > 0 ? undefined : 'no_results_parsed'
      };
    } catch (err: any) {
      return {
        success: false,
        results: [],
        provider: this.id,
        reason: err.name === 'AbortError' ? 'timeout' : err.message
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
