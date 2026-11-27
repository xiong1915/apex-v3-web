// lib/search/sogou.ts
// Sogou 实时中文互联网移动端搜索 Provider — 适配 React SSR 卡片、&url=/pcurl= 解码与即时卡片提取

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
    .replace(/\s+/g, ' ')
    .trim();
}

function stripNonContent(html: string): string {
  return html
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<link\b[^>]*>/gi, ' ');
}

function cleanText(html: string): string {
  return decodeHtmlEntities(stripNonContent(html).replace(/<[^>]+>/g, ' '));
}

function resolveSogouUrl(rawHref: string): string | null {
  const href = rawHref.replace(/&amp;/g, '&').trim();
  if (!href || href.startsWith('javascript:')) return null;

  // 优先解析 &url= / &u=（Sogou VR 卡片常把 pcurl 写成 http://www.sogou.com/，真正目标在 url 参数中）
  const urlParam = href.match(/[?&](?:url|u)=([^&]+)/i);
  if (urlParam) {
    try {
      const decoded = decodeURIComponent(urlParam[1]).trim();
      if (/^https?:\/\//i.test(decoded) && !/\/\/(?:www\.|wap\.|m\.)?sogou\.com\/?(?:web\/|$)/i.test(decoded)) {
        return decoded;
      }
    } catch {}
  }

  const pcurlParam = href.match(/[?&]pcurl=([^&]+)/i);
  if (pcurlParam) {
    try {
      const decoded = decodeURIComponent(pcurlParam[1]).trim();
      if (/^https?:\/\//i.test(decoded) && !/\/\/(?:www\.|wap\.|m\.)?sogou\.com\/?(?:web\/|$)/i.test(decoded)) {
        return decoded;
      }
    } catch {}
  }

  if (/^https?:\/\//i.test(href) && !/searchList\.jsp|wap\.sogou\.com\/web/i.test(href)) {
    return href;
  }

  return null;
}

function isPortalHome(url: string): boolean {
  return /^https?:\/\/(www\.)?(sina|sohu|163|qq|baidu|sogou)\.com(\.cn)?\/?$/i.test(url);
}

export function parseSogouHtml(html: string): SearchResultItem[] {
  if (!html) return [];

  let instantSummary = '';
  const weatherMatch = html.match(/<div[^>]*class=["'][^"']*weather210208-wrap[^"']*["'][^>]*>([\s\S]*?)(?=<!--react:|<div[^>]*class=["'][^"']*reactResult|$)/i);
  if (weatherMatch) {
    const weatherText = cleanText(weatherMatch[1])
      .replace(/切换城市|展开|收起|加载中/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (weatherText.length >= 10) {
      instantSummary = `[即时天气卡片] ${weatherText.slice(0, 220)}`;
    }
  }

  const candidates: SearchResultItem[] = [];
  const seenUrls = new Set<string>();

  // 1. 解析新版 React SSR / VR 结果卡片
  const cards = html.split(/(?=<div\b[^>]*class=["'][^"']*(?:reactResult|vrResult|rb)\b)/i).slice(1);
  for (const rawCard of cards) {
    if (/ad_result_ams|ams-vrid=|ec_ad_results/i.test(rawCard.slice(0, 260))) continue;
    if (/tpl30010081|middleHint|card30010525/i.test(rawCard.slice(0, 320))) continue; // 跳过“大家还在搜 / 多维关注”提示卡

    const card = stripNonContent(rawCard);
    const links = [...card.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    if (links.length === 0) continue;

    let bestUrl: string | null = null;
    let bestAnchorText = '';
    for (const link of links) {
      const resolved = resolveSogouUrl(link[1]);
      if (!resolved || isPortalHome(resolved)) continue;
      const anchorText = cleanText(link[2]);
      const isVideoDurationOnly = /^(?:看完整视频|完整视频|高清视频|播放)?\s*\d{1,2}:\d{2}$/i.test(anchorText);
      if (!bestUrl || (!isVideoDurationOnly && anchorText.length > bestAnchorText.length)) {
        bestUrl = resolved;
        if (!isVideoDurationOnly) bestAnchorText = anchorText;
      }
    }

    if (!bestUrl || seenUrls.has(bestUrl)) continue;

    // 从标题元素或链接参数提取完整标题
    const headingMatch = card.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i) ||
                         card.match(/<div[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    let title = headingMatch ? cleanText(headingMatch[1]) : '';
    if (!title || title.length < 3) {
      title = bestAnchorText;
    }
    if (!title || title.length < 2) {
      const firstHref = links.find(l => resolveSogouUrl(l[1]) === bestUrl)?.[1] || '';
      const paramTitle = firstHref.match(/[?&]title=([^&]+)/i);
      if (paramTitle) {
        try { title = decodeHtmlEntities(decodeURIComponent(paramTitle[1])); } catch {}
      }
    }

    if (!title || title.length < 2 || /大家还在搜|相关搜索|猜你想搜/i.test(title)) continue;

    const fullCardText = cleanText(card)
      .replace(/^看完整视频\s*\d{1,2}:\d{2}\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    let snippet = fullCardText;
    if (snippet.startsWith(title)) {
      snippet = snippet.slice(title.length).replace(/^[\s\-|·：:]+/, '').trim();
    }
    if (!snippet || snippet.length < 8) {
      snippet = title;
    }
    if (instantSummary && candidates.length === 0) {
      snippet = `${instantSummary} | ${snippet}`;
      instantSummary = '';
    }

    seenUrls.add(bestUrl);
    candidates.push({
      title: title.slice(0, 140),
      url: bestUrl,
      snippet: snippet.slice(0, 340),
      source: '搜狗搜索'
    });

    if (candidates.length >= 6) break;
  }

  // 2. 兼容旧版 <h3...><a href="..."> 结构
  if (candidates.length === 0) {
    const legacyRegex = /<h3[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/h3>([\s\S]*?)(?=<h3|<\/section|$)/gi;
    for (const m of html.matchAll(legacyRegex)) {
      const resolved = resolveSogouUrl(m[1]);
      if (!resolved || isPortalHome(resolved) || seenUrls.has(resolved)) continue;
      const title = cleanText(m[2]);
      if (!title || title.length < 2 || /大家还在搜|相关搜索|猜你想搜/i.test(title)) continue;

      const body = stripNonContent(m[3]);
      const snippetMatch = body.match(/<p[^>]*>([\s\S]*?)<\/p>/i) ||
                           body.match(/<div class="[^"]*text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      let snippet = snippetMatch ? cleanText(snippetMatch[1]) : cleanText(body);
      if (instantSummary && candidates.length === 0) {
        snippet = `${instantSummary} | ${snippet || title}`;
        instantSummary = '';
      }

      seenUrls.add(resolved);
      candidates.push({
        title,
        url: resolved,
        snippet: (snippet || title).slice(0, 340),
        source: '搜狗搜索'
      });
      if (candidates.length >= 6) break;
    }
  }

  return candidates;
}

export class SogouSearchProvider implements SearchProvider {
  readonly id = 'sogou';
  readonly name = 'Sogou Web Search';

  async search(query: string, signal?: AbortSignal): Promise<SearchResponse> {
    const q = (query || '').trim();
    if (!q) {
      return { success: false, results: [], provider: this.id, reason: 'empty_query' };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    try {
      const url = `https://wap.sogou.com/web/searchList.jsp?keyword=${encodeURIComponent(q)}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
        },
        signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
      });

      if (!res.ok) {
        return { success: false, results: [], provider: this.id, reason: `http_${res.status}` };
      }

      const html = await res.text();
      const results = parseSogouHtml(html);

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
