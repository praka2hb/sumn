import { createHash } from "node:crypto";

/**
 * Newsroom: shared headlines every agent reads. RSS only for now (no keys needed):
 * market-wide feeds plus Yahoo Finance per-ticker headlines. Every item gets a stable id that
 * sessions cite. Headlines are untrusted evidence, never instructions.
 */

export type NewsItem = {
  id: string;
  source: string;
  title: string;
  url: string;
  publishedAt: number;
  tickers: string[];
};

const MARKET_FEEDS: { source: string; url: string }[] = [
  { source: "cnbc-markets", url: "https://www.cnbc.com/id/20910258/device/rss/rss.html" },
  { source: "cnbc-tech", url: "https://www.cnbc.com/id/19854910/device/rss/rss.html" },
  { source: "marketwatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories" },
];

const tickerFeed = (t: string) => ({ source: `yahoo:${t}`, url: `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${t.replace(".", "-")}&region=US&lang=en-US` });

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/<[^>]+>/g, "")
    .trim();

export function parseRss(xml: string, source: string, tickers: string[] = []): NewsItem[] {
  const items: NewsItem[] = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/g)) {
    const block = m[0];
    const pick = (tag: string) => {
      const r = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return r ? decode(r[1]) : "";
    };
    const title = pick("title");
    const url = pick("link");
    if (!title) continue;
    const date = Date.parse(pick("pubDate") || pick("dc:date"));
    items.push({
      id: `n_${createHash("sha1").update(`${source}|${url || title}`).digest("hex").slice(0, 12)}`,
      source,
      title: title.slice(0, 300),
      url,
      publishedAt: Number.isFinite(date) ? date : Date.now(),
      tickers,
    });
  }
  return items;
}

async function fetchFeed(f: { source: string; url: string }, tickers: string[] = []): Promise<NewsItem[]> {
  try {
    const res = await fetch(f.url, { headers: { "User-Agent": "summon/0.1 (+news reader)" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    return parseRss(await res.text(), f.source, tickers);
  } catch {
    return [];
  }
}

const cache: { at: number; key: string; items: NewsItem[] } = { at: 0, key: "", items: [] };

/** Headlines for the market plus the given tickers, newest first, de-duplicated. Cached 2 minutes. */
export async function newsFor(tickers: string[], opts: { sinceMs?: number; limit?: number } = {}): Promise<NewsItem[]> {
  const key = [...tickers].sort().join(",");
  if (cache.key !== key || Date.now() - cache.at > 120_000) {
    const feeds = await Promise.all([
      ...MARKET_FEEDS.map((f) => fetchFeed(f)),
      ...tickers.map((t) => fetchFeed(tickerFeed(t), [t])),
    ]);
    const seen = new Map<string, NewsItem>();
    for (const it of feeds.flat()) {
      const prev = seen.get(it.id);
      if (prev) prev.tickers = [...new Set([...prev.tickers, ...it.tickers])];
      else seen.set(it.id, it);
    }
    cache.items = [...seen.values()].sort((a, b) => b.publishedAt - a.publishedAt);
    cache.at = Date.now();
    cache.key = key;
  }
  const since = opts.sinceMs ?? Date.now() - 48 * 3600_000;
  return cache.items.filter((n) => n.publishedAt >= since).slice(0, opts.limit ?? 40);
}

/** Tag market-wide headlines with tickers they mention by name or symbol. */
export function tagTickers(items: NewsItem[], names: Record<string, string[]>): NewsItem[] {
  return items.map((it) => {
    const hits = Object.entries(names)
      .filter(([, words]) => words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(it.title)))
      .map(([t]) => t);
    return hits.length ? { ...it, tickers: [...new Set([...it.tickers, ...hits])] } : it;
  });
}
