export interface ParsedTip {
  side: 'BUY' | 'SELL';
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
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const NUMBER = String.raw`\d+(?:\.\d+)?`;

/** Reads a pasted tip. Null when it names nothing to trade. */
export function parseTip(raw: string): ParsedTip | null {
  // Commas inside a number are thousands separators; between numbers they separate targets.
  const clean = raw.toUpperCase().replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/₹/g, ' ').replace(/\s+/g, ' ').trim();
  const option = /\b([A-Z&-]{2,15}) (\d{2,6}) ?(CE|PE)\b/.exec(clean);
  const share = /\b(?:BUY|SELL) ([A-Z&-]{2,15})\b/.exec(clean);
  const symbol = option?.[1] ?? share?.[1];
  if (!symbol) return null;

  const date = new RegExp(String.raw`\b(\d{1,2}) ?(${MONTHS.join('|')}) ?(\d{2})\b`).exec(clean);
  const entry = new RegExp(String.raw`(@|\bAT\b|\bABOVE\b|\bAROUND\b|\bNEAR\b|\bENTRY\b) ?:? ?(${NUMBER})`).exec(clean);
  const stop = new RegExp(String.raw`\b(?:SL|STOP ?LOSS)\b ?[:=-]? ?(${NUMBER})`).exec(clean);
  const targets: number[] = [];
  const list = new RegExp(String.raw`\b(?:T\d|TARGETS?|TGTS?)\b ?[:=-]? ?(${NUMBER}(?: ?[\/,] ?${NUMBER})*)`, 'g');
  for (const m of clean.matchAll(list)) targets.push(...m[1].split(/[\/,]/).map(Number));

  return {
    side: /\bSELL\b/.test(clean) && !/\bBUY\b/.test(clean) ? 'SELL' : 'BUY',
    symbol,
    strike: option ? Number(option[2]) : undefined,
    optionType: option ? (option[3] as 'CE' | 'PE') : undefined,
    expiry: date ? `20${date[3]}-${String(MONTHS.indexOf(date[2]) + 1).padStart(2, '0')}-${date[1].padStart(2, '0')}` : undefined,
    entry: entry ? Number(entry[2]) : undefined,
    trigger: entry?.[1] === 'ABOVE',
    stopLoss: stop ? Number(stop[1]) : undefined,
    targets,
  };
}

/** Units to trade: as many whole lots as the amount pays for, or 0 when it cannot pay for one. */
export function sizeTip(amount: number, price: number, lotSize: number): number {
  return price > 0 && lotSize > 0 ? Math.floor(amount / (price * lotSize)) * lotSize : 0;
}

/** "50, 25": sell half at the first target and a quarter at the second; the rest waits for the last. */
export function bookAtOf(percents: string, targets: number[]): Array<{ price: number; pct: number }> {
  const pcts = percents.split(',').map((p) => Number(p.trim()));
  let left = 100;
  return [...targets].sort((a, b) => a - b).slice(0, -1).slice(0, 3).flatMap((price, i) => {
    const pct = Math.min(left, pcts[i] > 0 ? pcts[i] : 0);
    if (!pct) return [];
    left -= pct;
    return [{ price, pct }];
  });
}
