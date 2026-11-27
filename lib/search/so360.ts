// lib/search/so360.ts
// 360 搜索 (www.so.com) 实时网页搜索 Provider — 解析 data-mdurl 直链与干净摘要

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

function stripNonContentTags(html: string): string {
  return html
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ');
}

export function parseSo360Html(html: string): SearchResultItem[] {
  if (!html) return [];
  const blocks = html.split(/(?=<li\b[^>]*class=["'][^"']*\bres-list\b)/i).slice(1, 14);
  const results: SearchResultItem[] = [];
  const seenUrls = new Set<string>();

  for (const rawBlock of blocks) {
    if (/(?:mohe-ai_qa_ads|data-result-type=["']ad|class=["'][^"']*e_bi|_ads_)/i.test(rawBlock)) {
      continue;
    }

    const block = stripNonContentTags(rawBlock);
    const titleMatch =
      block.match(/<h3[^>]*class=["'][^"']*res-title[^"']*["'][^>]*>[\s\S]*?<a\b([^>]*)>([\s\S]*?)<\/a>[\s\S]*?<\/h3>/i) ||
      block.match(/<h3[^>]*>[\s\S]*?<a\b([^>]*)>([\s\S]*?)<\/a>[\s\S]*?<\/h3>/i);

    let attrs = titleMatch?.[1] || '';
    let rawTitle = titleMatch?.[2] || '';

    // 兼容新闻聚合卡 (.mohe-news / .mh-first)
    if (!titleMatch && /mohe-news|mh-first/i.test(block)) {
      const newsLinkMatch = block.match(/<a\b([^>]*data-mdurl=["'][^"']+["'][^>]*)>([\s\S]*?)<\/a>/i);
      if (newsLinkMatch) {
        attrs = newsLinkMatch[1];
        rawTitle = newsLinkMatch[2];
      }
    }

    if (!attrs && !rawTitle) continue;

    const mdUrlMatch = attrs.match(/\bdata-mdurl=["']([^"']+)["']/i);
    const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
    const candidateUrl = decodeHtmlEntities(mdUrlMatch?.[1] || hrefMatch?.[1] || '');

    if (!candidateUrl || !/^https?:\/\//i.test(candidateUrl)) continue;
    if (/\/\/(?:www\.)?so\.com\/(?:link|s)\b/i.test(candidateUrl)) continue;
    if (/^https?:\/\/(www\.)?(sina|sohu|163|qq|baidu|so|sogou)\.com(\.cn)?\/?$/i.test(candidateUrl)) continue;

    const title = decodeHtmlEntities(rawTitle);
    if (!title || title.length < 2) continue;
    if (/大家还在搜|相关搜索|猜你想搜|查看更多/i.test(title)) continue;
    if (seenUrls.has(candidateUrl)) continue;
    seenUrls.add(candidateUrl);

    const descMatch =
      block.match(/<p[^>]*class=["'][^"']*res-desc[^"']*["'][^>]*>([\s\S]*?)<\/p>/i) ||
      block.match(/<div[^>]*class=["'][^"']*(?:res-rich|mh-first-cont|res-comm-con)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
      block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);

    let snippet = descMatch ? decodeHtmlEntities(descMatch[1]) : '';
    if (!snippet) {
      snippet = decodeHtmlEntities(block.replace(/<h3[\s\S]*?<\/h3>/gi, ' ')).slice(0, 320);
    }

    results.push({
      title,
      url: candidateUrl,
      snippet: snippet || title,
      source: '360搜索'
    });

    if (results.length >= 6) break;
  }

  return results;
}

export class So360SearchProvider implements SearchProvider {
  readonly id = 'so360';
  readonly name = '360 Web Search';

  async search(query: string, signal?: AbortSignal): Promise<SearchResponse> {
    const q = (query || '').trim();
    if (!q) {
      return { success: false, results: [], provider: this.id, reason: 'empty_query' };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    try {
      const url = `https://www.so.com/s?q=${encodeURIComponent(q)}`;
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
      const results = parseSo360Html(html);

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
