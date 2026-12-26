import { Db } from 'mongodb';

export interface Quote {
  price: number;
  previousClose: number;
}
export type QuoteFetcher = (symbol: string) => Promise<Quote | null>;

/** Yahoo chart endpoint: unlicensed, development only. Disabled in production unless explicitly allowed. */
export function isSourceAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' || env.MARKET_DATA_ALLOW_UNLICENSED === 'true';
}

export const yahooFetcher: QuoteFetcher = async (symbol) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.NS?interval=1m&range=1d`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: { result?: Array<{ meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number } }> };
    };
    const meta = json.chart?.result?.[0]?.meta;
    if (!meta?.regularMarketPrice || meta.regularMarketPrice <= 0) return null;
    return {
      price: meta.regularMarketPrice,
      previousClose: meta.chartPreviousClose ?? meta.previousClose ?? meta.regularMarketPrice,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/** Re-prices every holding in every portfolio. Returns counts; symbols without a quote are left untouched. */
export async function refreshAllPortfolios(db: Db, fetchQuote: QuoteFetcher = yahooFetcher) {
  const portfolios = db.collection('portfolios');
  const docs = await portfolios.find({ 'holdings.0': { $exists: true } }, { projection: { holdings: 1 } }).toArray();
  const symbols = [...new Set(docs.flatMap((d) => (d.holdings as Array<{ symbol: string }>).map((h) => h.symbol)))];
  const quotes = new Map<string, Quote>();
  await Promise.all(
    symbols.map(async (s) => {
      const q = await fetchQuote(s);
      if (q) quotes.set(s, q);
    }),
  );
  const now = new Date();
  let holdingsUpdated = 0;
  let portfoliosUpdated = 0;
  for (const doc of docs) {
    const holdings = doc.holdings as Array<{ symbol: string; currentPrice: number; previousClose?: number; priceUpdatedAt?: Date }>;
    let changed = false;
    for (const h of holdings) {
      const q = quotes.get(h.symbol);
      if (!q) continue;
      h.currentPrice = q.price;
      h.previousClose = q.previousClose;
      h.priceUpdatedAt = now;
      holdingsUpdated++;
      changed = true;
    }
    if (changed) {
      await portfolios.updateOne({ _id: doc._id }, { $set: { holdings } });
      portfoliosUpdated++;
    }
  }
  return { symbols: symbols.length, quoted: quotes.size, holdingsUpdated, portfoliosUpdated };
}
