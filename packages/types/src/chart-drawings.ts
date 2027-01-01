/** Price and time of one end of a drawing; time is in epoch seconds. */
export interface ChartAnchor {
  time: number;
  price: number;
}

const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/** Retracement prices of a move: 0 is where it ended and 1 where it started. */
export function fibRetracements(start: number, end: number): Array<{ ratio: number; price: number }> {
  return FIB_RATIOS.map((ratio) => ({ ratio, price: Math.round((end - (end - start) * ratio) * 100) / 100 }));
}

/** The bar holding a time; null before the first bar or past where the last one would end. */
export function barAt(time: number, barTimes: number[]): number | null {
  const n = barTimes.length;
  if (n < 2 || time < barTimes[0] || time >= barTimes[n - 1] + (barTimes[n - 1] - barTimes[n - 2])) return null;
  let i = n - 1;
  while (barTimes[i] > time) i -= 1;
  return barTimes[i];
}

/**
 * The two points of a trend line on the given bar times, oldest first. A line drawn on another interval
 * moves to the bar holding its time; null when the bars do not reach both ends.
 */
export function trendPoints(a: ChartAnchor, b: ChartAnchor, barTimes: number[]): [ChartAnchor, ChartAnchor] | null {
  const n = barTimes.length;
  if (n < 2) return null;
  const snap = ({ time, price }: ChartAnchor): ChartAnchor | null => {
    const bar = barAt(time, barTimes);
    return bar === null ? null : { time: bar, price };
  };
  const first = snap(a.time <= b.time ? a : b);
  const second = snap(a.time <= b.time ? b : a);
  return first && second && first.time !== second.time ? [first, second] : null;
}

/** The move from the first point to the second: price change, percent and number of bars. */
export function measureMove(a: ChartAnchor, b: ChartAnchor, barTimes: number[]): { change: number; percent: number; bars: number } | null {
  if (!trendPoints(a, b, barTimes) || a.price === 0) return null;
  const change = Math.round((b.price - a.price) * 100) / 100;
  const bars = Math.abs(barTimes.indexOf(barAt(b.time, barTimes)!) - barTimes.indexOf(barAt(a.time, barTimes)!));
  return { change, percent: Math.round((change / a.price) * 10_000) / 100, bars };
}
