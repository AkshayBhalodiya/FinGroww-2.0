export interface ParsedTip {
  /** MOVE_STOP changes the stop-loss of something held; `stopLoss` is the new level. */
  side: 'BUY' | 'SELL' | 'MOVE_STOP';
  symbol: string;
  strike?: number;
  optionType?: 'CE' | 'PE';
  /** Expiry written in the tip, as YYYY-MM-DD. */
  expiry?: string;
  entry?: number;
  /** "Above X": the tip wants a buy only once the price reaches X. */
  trigger: boolean;
  stopLoss?: number;
  targets: number[];
  /** For a sale: how much of the holding, in percent. */
  sellPct?: number;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const NUMBER = String.raw`\d+(?:\.\d+)?`;
/** Words of a follow-up message that are never the symbol. */
const NOT_A_SYMBOL = new Set(
  'BUY SELL EXIT BOOK HALF ALL IN NOW PROFIT PROFITS MOVE TRAIL SHIFT SL STOP STOPLOSS LOSS TO OF FOR THE AT YOUR POSITION QTY AND FROM HERE CMP'.split(' '),
);

/** Reads a pasted tip or a follow-up to one. Null when it names nothing to trade. */
export function parseTip(raw: string): ParsedTip | null {
  // Commas inside a number are thousands separators; between numbers they separate targets.
  const clean = raw.toUpperCase().replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/₹/g, ' ').replace(/\s+/g, ' ').trim();
  const option = /\b([A-Z&-]{2,15}) (\d{2,6}) ?(CE|PE)\b/.exec(clean);
  const date = new RegExp(String.raw`\b(\d{1,2}) ?(${MONTHS.join('|')}) ?(\d{2})\b`).exec(clean);
  const entry = new RegExp(String.raw`(@|\bAT\b|\bABOVE\b|\bAROUND\b|\bNEAR\b|\bENTRY\b) ?:? ?(${NUMBER})`).exec(clean);
  const stop = new RegExp(String.raw`\b(?:SL|STOP ?LOSS)\b ?[:=-]? ?(${NUMBER})`).exec(clean);
  const targets: number[] = [];
  const list = new RegExp(String.raw`\b(?:T\d|TARGETS?|TGTS?)\b ?[:=-]? ?(${NUMBER}(?: ?[\/,] ?${NUMBER})*)`, 'g');
  for (const m of clean.matchAll(list)) targets.push(...m[1]!.split(/[\/,]/).map(Number));

  const buy = /\bBUY\b/.test(clean);
  const newStop = !buy && /\b(?:MOVE|TRAIL|SHIFT)\b/.test(clean) && /\b(?:SL|STOP ?LOSS)\b/.test(clean)
    ? new RegExp(String.raw`\bTO ?(${NUMBER})`).exec(clean)
    : null;
  const part = /\b(?:BOOK|SELL|EXIT)\b[^%]*?(\d{1,3}) ?%/.exec(clean);
  const half = /\b(?:BOOK|SELL|EXIT) HALF\b/.test(clean);
  // "Book 50% at the first target" inside a buy call has a stop or targets of its own.
  const sale = !buy && !newStop && (/\b(?:SELL|EXIT)\b/.test(clean) || (Boolean(part || half) && !stop && !targets.length));

  const named = newStop || sale ? clean.split(' ').find((w) => /^[A-Z&-]{2,15}$/.test(w) && !NOT_A_SYMBOL.has(w)) : /\bBUY ([A-Z&-]{2,15})\b/.exec(clean)?.[1];
  const symbol = option?.[1] ?? named;
  if (!symbol) return null;

  const contract = {
    symbol,
    strike: option ? Number(option[2]) : undefined,
    optionType: option ? (option[3] as 'CE' | 'PE') : undefined,
    expiry: date ? `20${date[3]}-${String(MONTHS.indexOf(date[2]!) + 1).padStart(2, '0')}-${date[1]!.padStart(2, '0')}` : undefined,
  };
  if (newStop) return { side: 'MOVE_STOP', ...contract, trigger: false, stopLoss: Number(newStop[1]), targets: [] };
  return {
    side: sale ? 'SELL' : 'BUY',
    ...contract,
    entry: entry ? Number(entry[2]) : undefined,
    trigger: entry?.[1] === 'ABOVE',
    stopLoss: stop ? Number(stop[1]) : undefined,
    targets,
    sellPct: sale ? Math.min(100, Math.max(1, part ? Number(part[1]) : half ? 50 : 100)) : undefined,
  };
}

/** Units to sell for a part of a holding, in whole lots; 0 when that part is under one lot. */
export function tipSellQuantity(held: number, pct: number, lotSize: number): number {
  return pct >= 100 ? held : Math.floor((held * pct) / 100 / lotSize) * lotSize;
}
