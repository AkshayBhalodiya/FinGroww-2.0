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

/**
 * The two points of a trend line on the given bar times, oldest first. A line drawn on another interval
 * moves to the bar holding its time; null when the bars do not reach both ends.
 */
export function trendPoints(a: ChartAnchor, b: ChartAnchor, barTimes: number[]): [ChartAnchor, ChartAnchor] | null {
  const n = barTimes.length;
  if (n < 2) return null;
  const end = barTimes[n - 1] + (barTimes[n - 1] - barTimes[n - 2]);
  const snap = ({ time, price }: ChartAnchor): ChartAnchor | null => {
    if (time < barTimes[0] || time >= end) return null;
    let i = n - 1;
    while (barTimes[i] > time) i -= 1;
    return { time: barTimes[i], price };
  };
  const first = snap(a.time <= b.time ? a : b);
  const second = snap(a.time <= b.time ? b : a);
  return first && second && first.time !== second.time ? [first, second] : null;
}
