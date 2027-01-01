import { IChartApi, ISeriesApi, ISeriesPrimitive, SeriesType, Time, UTCTimestamp } from 'lightweight-charts';
import { ChartAnchor, barAt, measureMove } from '@atp/types';

export interface Shape {
  kind: 'RECT' | 'MEASURE' | 'TEXT';
  a: ChartAnchor;
  b: ChartAnchor;
  text?: string;
}

const COLOR = '#eab308';
const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Where an end of a drawing is on screen; nulls when its bar is not loaded. */
export function screenPoint(chart: IChartApi, series: ISeriesApi<SeriesType>, point: ChartAnchor, barTimes: number[], offset: number) {
  const bar = barAt(point.time, barTimes);
  return {
    x: bar === null ? null : chart.timeScale().timeToCoordinate((bar + offset) as UTCTimestamp),
    y: series.priceToCoordinate(point.price),
  };
}

/** Draws a rectangle, a measured move or a note over the price series. `current` is read on every paint. */
export function shapePrimitive(chart: IChartApi, series: ISeriesApi<SeriesType>, current: () => Shape, barTimes: number[], offset: number) {
  let repaint = () => {};
  const primitive: ISeriesPrimitive<Time> = {
    attached: ({ requestUpdate }) => {
      repaint = requestUpdate;
    },
    paneViews: () => [{
      renderer: () => ({
        draw: (target) => target.useMediaCoordinateSpace(({ context }) => {
          const shape = current();
          const a = screenPoint(chart, series, shape.a, barTimes, offset);
          const b = screenPoint(chart, series, shape.b, barTimes, offset);
          if (a.x === null || a.y === null || b.x === null || b.y === null) return;
          context.save();
          context.font = '12px sans-serif';
          context.lineWidth = 1;
          if (shape.kind === 'TEXT') {
            context.fillStyle = COLOR;
            context.fillText(shape.text ?? '', a.x + 6, a.y - 6);
            context.beginPath();
            context.arc(a.x, a.y, 3, 0, 2 * Math.PI);
            context.fill();
          } else {
            const move = shape.kind === 'MEASURE' ? measureMove(shape.a, shape.b, barTimes) : null;
            const tone = !move ? COLOR : move.change < 0 ? '#e5484d' : '#4cc38a';
            context.globalAlpha = 0.14;
            context.fillStyle = tone;
            context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
            context.globalAlpha = 1;
            context.strokeStyle = tone;
            context.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
            if (move) {
              context.fillStyle = tone;
              context.textAlign = 'center';
              context.fillText(`${signed(move.change)} (${signed(move.percent)}%) · ${move.bars} bars`, (a.x + b.x) / 2, Math.min(a.y, b.y) - 6);
            }
          }
          context.restore();
        }),
      }),
    }],
  };
  return { primitive, repaint: () => repaint() };
}
