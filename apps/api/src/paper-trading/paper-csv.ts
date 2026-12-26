/** One filled paper order as it appears in the trades export. */
export interface TradeCsvRow {
  symbol: string;
  side: string;
  quantity: number;
  price: number;
  fees: number;
  filledAt: string;
}

export const TRADES_CSV_HEADER = 'symbol,side,quantity,price,fees,filledAt,label';

/** Characters that make a spreadsheet treat a text cell as a formula. */
const FORMULA_LEADING = /^[=+\-@\t\r]/;

/**
 * RFC 4180 cell. Text starting with a formula character is prefixed with an apostrophe
 * so a spreadsheet shows it as text. Numbers are written as-is, so negative values stay numeric.
 */
export function csvCell(value: string | number): string {
  if (typeof value === 'number') {
    return String(value);
  }
  let text = value;
  if (FORMULA_LEADING.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toTradesCsv(rows: TradeCsvRow[]): string {
  const lines = [TRADES_CSV_HEADER];
  for (const row of rows) {
    lines.push(
      [csvCell(row.symbol), csvCell(row.side), csvCell(row.quantity), csvCell(row.price), csvCell(row.fees), csvCell(row.filledAt), csvCell('SIMULATED')].join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}
