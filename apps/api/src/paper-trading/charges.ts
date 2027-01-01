export type ChargeSegment = 'DELIVERY' | 'INTRADAY' | 'FUTURE' | 'OPTION';

/**
 * NSE rates as a share of turnover (the premium for an option), taken from the charge pages Zerodha and Upstox
 * publish, January 2027. The investor protection fund levy is left out: the two pages disagree on it.
 */
const RATES: Record<ChargeSegment, { sttBuy: number; sttSell: number; exchange: number; stampBuy: number }> = {
  DELIVERY: { sttBuy: 0.001, sttSell: 0.001, exchange: 0.0000307, stampBuy: 0.00015 },
  INTRADAY: { sttBuy: 0, sttSell: 0.00025, exchange: 0.0000307, stampBuy: 0.00003 },
  FUTURE: { sttBuy: 0, sttSell: 0.0005, exchange: 0.0000183, stampBuy: 0.00002 },
  OPTION: { sttBuy: 0, sttSell: 0.0015, exchange: 0.0003553, stampBuy: 0.00003 },
};
const SEBI = 0.000001;
const GST = 0.18;

/** Taxes and exchange fees of one fill, including the GST on the brokerage. Brokerage itself is not included. */
export function statutoryCharges(segment: ChargeSegment, side: 'BUY' | 'SELL', turnover: number, brokerage: number): number {
  const rate = RATES[segment];
  const exchange = turnover * rate.exchange;
  const sebi = turnover * SEBI;
  const stt = turnover * (side === 'BUY' ? rate.sttBuy : rate.sttSell);
  const stamp = side === 'BUY' ? turnover * rate.stampBuy : 0;
  const gst = (brokerage + exchange + sebi) * GST;
  return Math.round((stt + exchange + sebi + stamp + gst + Number.EPSILON) * 100) / 100;
}
