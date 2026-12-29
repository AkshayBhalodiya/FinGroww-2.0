export interface CsvHolding {
  symbol: string;
  sector: string;
  quantity: number;
  averageCost: number;
  currentPrice: number;
}

/** Column names used by common Indian broker holding exports. */
const COLUMNS = {
  symbol: ['symbol', 'instrument', 'tradingsymbol', 'scrip', 'stock'],
  quantity: ['quantity', 'qty', 'qtyavailable', 'totalquantity'],
  averageCost: ['averagecost', 'avgcost', 'averageprice', 'avgprice', 'buyaverage', 'avgbuyprice'],
  currentPrice: ['currentprice', 'ltp', 'previousclosingprice', 'marketprice'],
  sector: ['sector'],
};

function cells(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      out.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  out.push(cell.trim());
  return out;
}

const plain = (value: string) => value.toLowerCase().replace(/[^a-z]/g, '');
const amount = (value: string | undefined) => Number((value ?? '').replace(/[,\u20b9\s]/g, ''));

/** Reads a broker's holdings export. Rows that cannot be read are reported by line number, not guessed. */
export function parseHoldingsCsv(text: string): { holdings: CsvHolding[]; skipped: number[]; error?: string } {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/);
  const headerAt = lines.findIndex((line) => {
    const names = cells(line).map(plain);
    return COLUMNS.symbol.some((n) => names.includes(n)) && COLUMNS.quantity.some((n) => names.includes(n));
  });
  if (headerAt < 0) return { holdings: [], skipped: [], error: 'No column names found. The file needs symbol, quantity and average price.' };

  const header = cells(lines[headerAt]).map(plain);
  const column = (names: string[]) => header.findIndex((h) => names.includes(h));
  const at = {
    symbol: column(COLUMNS.symbol),
    quantity: column(COLUMNS.quantity),
    averageCost: column(COLUMNS.averageCost),
    currentPrice: column(COLUMNS.currentPrice),
    sector: column(COLUMNS.sector),
  };
  if (at.averageCost < 0) return { holdings: [], skipped: [], error: 'No average price column found.' };

  const holdings: CsvHolding[] = [];
  const skipped: number[] = [];
  lines.slice(headerAt + 1).forEach((line, index) => {
    if (!line.trim()) return;
    const row = cells(line);
    const symbol = (row[at.symbol] ?? '').toUpperCase().replace(/-EQ$/, '');
    const quantity = amount(row[at.quantity]);
    const averageCost = amount(row[at.averageCost]);
    if (!symbol || !Number.isInteger(quantity) || quantity < 1 || !(averageCost >= 0.05)) {
      skipped.push(headerAt + index + 2);
      return;
    }
    const price = at.currentPrice >= 0 ? amount(row[at.currentPrice]) : NaN;
    holdings.push({
      symbol,
      sector: (at.sector >= 0 && row[at.sector]) || 'OTHER',
      quantity,
      averageCost,
      // Without a price in the file, cost is used until the user presses Refresh.
      currentPrice: price >= 0.05 ? price : averageCost,
    });
  });
  return { holdings, skipped };
}
