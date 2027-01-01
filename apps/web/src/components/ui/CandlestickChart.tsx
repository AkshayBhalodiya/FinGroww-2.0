'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AreaSeries, CandlestickSeries, ColorType, HistogramSeries, IChartApi, ISeriesApi, LineSeries, LineStyle,
  LogicalRange, SeriesType, UTCTimestamp, createChart,
} from 'lightweight-charts';
import { ChartAnchor, MarketCandleDto, ema, fibRetracements, macd, rsi, sessionLevels, supertrend, trendPoints, vwap } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Shape, screenPoint, shapePrimitive } from './chartShapes';

export interface ChartSetupOverlay {
  direction: 'BUY' | 'SELL';
  entryMin: number;
  entryMax: number;
  stopLoss: number;
  targets: number[];
}

export type ChartStyle = 'CANDLES' | 'LINE' | 'AREA';

const INDICATORS = ['EMA 9/21', 'EMA 50', 'VWAP', 'Supertrend', '20-bar high/low', 'Day levels', 'RSI', 'MACD'] as const;
type Indicator = (typeof INDICATORS)[number];

const IST_SECONDS = 5.5 * 3_600;

const pill = (on: boolean) => ({
  height: 28,
  padding: '0 10px',
  borderRadius: 999,
  fontSize: '0.75rem',
  border: '1px solid ' + (on ? colors.brandPrimary : colors.borderSubtle),
  backgroundColor: on ? 'var(--bg-elevated)' : 'transparent',
  color: on ? colors.textPrimary : colors.textSecondary,
}) as const;

interface Drawing {
  kind: 'TREND' | 'FIB' | Shape['kind'];
  a: ChartAnchor;
  b: ChartAnchor;
  text?: string;
}

type Tool = 'LEVEL' | Drawing['kind'];

const isDrawing = (d: unknown): d is Drawing => {
  const { kind, a, b } = (d ?? {}) as Partial<Drawing>;
  return ['TREND', 'FIB', 'RECT', 'MEASURE', 'TEXT'].includes(kind ?? '') && [a?.time, a?.price, b?.time, b?.price].every((n) => typeof n === 'number');
};

/** What the user drew, kept in this browser per symbol. */
function readSaved<T>(key: string, valid: (item: unknown) => item is T): T[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(saved) ? saved.filter(valid) : [];
  } catch {
    return [];
  }
}

const isPrice = (n: unknown): n is number => typeof n === 'number';

export function CandlestickChart({
  candles,
  symbol,
  viewKey,
  style = 'CANDLES',
  height = 340,
  setupOverlay = null,
}: {
  candles: MarketCandleDto[];
  symbol: string;
  /** Zoom is kept while this stays the same, so a refresh does not jump the chart. */
  viewKey: string;
  style?: ChartStyle;
  height?: number;
  setupOverlay?: ChartSetupOverlay | null;
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const view = useRef<{ key: string; range: LogicalRange } | null>(null);
  const [active, setActive] = useState<Indicator[]>([]);
  const [tool, setTool] = useState<Tool | null>(null);
  /** First end of a two-click drawing. */
  const [pending, setPending] = useState<ChartAnchor | null>(null);
  /** What the next note will say; a ref so typing does not rebuild the chart. */
  const note = useRef('');
  const storageKey = `atp_chart_levels_${symbol}`;
  const [drawn, setDrawn] = useState<{ key: string; prices: number[] }>({ key: '', prices: [] });
  const levels = drawn.key === storageKey ? drawn.prices : [];
  const drawingsKey = `atp_chart_drawings_${symbol}`;
  const [shapes, setShapes] = useState<{ key: string; items: Drawing[] }>({ key: '', items: [] });
  const drawings = shapes.key === drawingsKey ? shapes.items : [];
  // VWAP restarts every session, so it only means something on intraday bars.
  const intraday = candles.length > 1 && candles.some((c) => c.volume > 0) && Date.parse(candles[1].openTime) - Date.parse(candles[0].openTime) < 20 * 60 * 60_000;

  useEffect(() => setDrawn({ key: storageKey, prices: readSaved(storageKey, isPrice) }), [storageKey]);
  useEffect(() => {
    setShapes({ key: drawingsKey, items: readSaved(drawingsKey, isDrawing) });
    setPending(null);
  }, [drawingsKey]);

  const saveDrawings = (items: Drawing[]) => {
    window.localStorage.setItem(drawingsKey, JSON.stringify(items));
    setShapes({ key: drawingsKey, items });
  };

  const pickTool = (next: Tool) => {
    setTool((current) => (current === next ? null : next));
    setPending(null);
  };

  const saveLevels = (prices: number[]) => {
    window.localStorage.setItem(storageKey, JSON.stringify(prices));
    setDrawn({ key: storageKey, prices });
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: colors.textSecondary },
      grid: { vertLines: { color: 'rgba(148, 163, 184, 0.08)' }, horzLines: { color: 'rgba(148, 163, 184, 0.08)' } },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: colors.borderSubtle },
      rightPriceScale: { borderColor: colors.borderSubtle },
    });
    chartRef.current = chart;

    const deduped = new Map<number, MarketCandleDto>();
    for (const c of candles) {
      const ts = Math.floor(new Date(c.openTime).getTime() / 1000);
      if (Number.isFinite(ts)) deduped.set(ts, c);
    }
    const sorted = [...deduped.entries()].sort((a, b) => a[0] - b[0]);
    const bars = sorted.map(([, c]) => c);
    // The axis prints whatever it is given as UTC, so the times are moved to read as IST.
    const times = sorted.map(([time]) => (time + IST_SECONDS) as UTCTimestamp);
    const closes = bars.map((c) => c.close);

    let main: ISeriesApi<SeriesType>;
    if (style === 'CANDLES') {
      const series = chart.addSeries(CandlestickSeries, {
        upColor: colors.bullish, downColor: colors.bearish, borderVisible: false, wickUpColor: colors.bullish, wickDownColor: colors.bearish,
      });
      series.setData(bars.map((c, i) => ({ time: times[i], open: c.open, high: c.high, low: c.low, close: c.close })));
      main = series;
    } else {
      const series = style === 'LINE'
        ? chart.addSeries(LineSeries, { color: '#60a5fa', lineWidth: 2 })
        : chart.addSeries(AreaSeries, { lineColor: '#60a5fa', topColor: 'rgba(96, 165, 250, 0.35)', bottomColor: 'rgba(96, 165, 250, 0)' });
      series.setData(bars.map((c, i) => ({ time: times[i], value: c.close })));
      main = series;
    }

    if (bars.some((c) => c.volume > 0)) {
      const volumeSeries = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '' });
      volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      volumeSeries.setData(
        bars.map((c, i) => ({ time: times[i], value: c.volume, color: c.close >= c.open ? 'rgba(76, 195, 138, 0.32)' : 'rgba(229, 72, 77, 0.32)' })),
      );
    }

    const line = (values: Array<number | null>, color: string, title: string, pane = 0) => {
      const series = chart.addSeries(LineSeries, { color, lineWidth: 1, title, priceLineVisible: false, lastValueVisible: false }, pane);
      series.setData(values.flatMap((value, i) => (value === null ? [] : [{ time: times[i], value }])));
      return series;
    };
    const level = (price: number, color: string, title: string, lineStyle = LineStyle.Dashed) =>
      main.createPriceLine({ price, color, lineWidth: 1, lineStyle, axisLabelVisible: true, title });

    if (active.includes('EMA 9/21')) {
      line(ema(closes, 9), '#f5b942', 'EMA 9');
      line(ema(closes, 21), '#f472b6', 'EMA 21');
    }
    if (active.includes('EMA 50')) line(ema(closes, 50), '#a78bfa', 'EMA 50');
    if (active.includes('VWAP') && intraday) line(vwap(bars), '#38bdf8', 'VWAP');
    if (active.includes('Supertrend')) {
      const trend = supertrend(bars);
      const series = chart.addSeries(LineSeries, { lineWidth: 2, title: 'Supertrend', priceLineVisible: false, lastValueVisible: false });
      series.setData(trend.flatMap((p, i) => (p ? [{ time: times[i], value: p.value, color: p.up ? colors.bullish : colors.bearish }] : [])));
    }
    if (active.includes('20-bar high/low')) {
      const recent = bars.slice(-20);
      level(Math.max(...recent.map((c) => c.high)), '#94a3b8', '20-bar high', LineStyle.Dotted);
      level(Math.min(...recent.map((c) => c.low)), '#94a3b8', '20-bar low', LineStyle.Dotted);
    }
    if (active.includes('Day levels') && intraday) {
      const day = sessionLevels(candles);
      const marks: Array<[number | null, string, string]> = [
        [day.prevDayHigh, '#fb923c', 'PDH'],
        [day.prevDayLow, '#fb923c', 'PDL'],
        [day.openingHigh, '#94a3b8', 'ORH'],
        [day.openingLow, '#94a3b8', 'ORL'],
      ];
      for (const [value, color, title] of marks) if (value !== null) level(value, color, title);
    }
    let pane = 1;
    if (active.includes('RSI')) {
      const series = line(rsi(closes), '#e879f9', 'RSI 14', pane);
      for (const at of [30, 70]) series.createPriceLine({ price: at, color: 'rgba(148, 163, 184, 0.5)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' });
      pane += 1;
    }
    if (active.includes('MACD')) {
      const values = macd(closes);
      const histogram = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
      histogram.setData(values.histogram.flatMap((value, i) => (value === null ? [] : [{ time: times[i], value, color: value >= 0 ? 'rgba(76, 195, 138, 0.6)' : 'rgba(229, 72, 77, 0.6)' }])));
      line(values.line, '#60a5fa', 'MACD', pane);
      line(values.signal, '#f5b942', 'Signal', pane);
    }

    if (setupOverlay) {
      const entryMid = Math.round(((setupOverlay.entryMin + setupOverlay.entryMax) / 2) * 100) / 100;
      level(entryMid, '#3b82f6', `${setupOverlay.direction} Entry`);
      level(setupOverlay.stopLoss, '#e5484d', 'SL', LineStyle.Solid);
      setupOverlay.targets.slice(0, 3).forEach((t, i) => level(t, '#4cc38a', `T${i + 1}`, LineStyle.Dotted));
    }
    // What can be picked up with the pointer: its place on screen, and how it follows.
    const handles: Array<{ at: () => { x: number | null; y: number | null }; move: (price: number, time: number | null) => void; save: () => void }> = [];
    const atPrice = (price: () => number) => () => ({ x: null, y: main.priceToCoordinate(price()) });

    levels.forEach((saved, index) => {
      let value = saved;
      const drawnLine = level(value, '#eab308', 'Your level', LineStyle.Solid);
      handles.push({
        at: atPrice(() => value),
        move: (price) => {
          value = price;
          drawnLine.applyOptions({ price });
        },
        save: () => saveLevels(levels.map((p, i) => (i === index ? value : p))),
      });
    });

    const barTimes = sorted.map(([time]) => time);
    drawings.forEach((d, index) => {
      const next = { ...d };
      const save = () => saveDrawings(drawings.map((old, i) => (i === index ? next : old)));
      if (d.kind === 'FIB') {
        const lines = fibRetracements(d.a.price, d.b.price).map((f) => level(f.price, '#2dd4bf', `Fib ${Math.round(f.ratio * 1000) / 10}%`, LineStyle.Dotted));
        // The 100% line is where the move started and the 0% line where it ended; dragging either redraws the rest.
        for (const end of ['a', 'b'] as const) {
          handles.push({
            at: atPrice(() => next[end].price),
            move: (price) => {
              next[end] = { ...next[end], price };
              fibRetracements(next.a.price, next.b.price).forEach((f, i) => lines[i].applyOptions({ price: f.price }));
            },
            save,
          });
        }
        return;
      }
      if (d.kind === 'RECT' || d.kind === 'MEASURE' || d.kind === 'TEXT') {
        const kind = d.kind;
        const shape = shapePrimitive(chart, main, () => ({ ...next, kind }), barTimes, IST_SECONDS);
        main.attachPrimitive(shape.primitive);
        for (const end of kind === 'TEXT' ? (['a'] as const) : (['a', 'b'] as const)) {
          handles.unshift({
            at: () => screenPoint(chart, main, next[end], barTimes, IST_SECONDS),
            move: (price, time) => {
              const moved = { time: time ?? next[end].time, price };
              if (kind === 'TEXT') next.a = next.b = moved;
              else next[end] = trendPoints(moved, next[end === 'a' ? 'b' : 'a'], barTimes) ? moved : { ...next[end], price };
              shape.repaint();
            },
            save,
          });
        }
        return;
      }
      if (!trendPoints(d.a, d.b, barTimes)) return;
      const series = chart.addSeries(LineSeries, { color: '#eab308', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      const plot = () => {
        const ends = trendPoints(next.a, next.b, barTimes);
        if (ends) series.setData(ends.map((e) => ({ time: (e.time + IST_SECONDS) as UTCTimestamp, value: e.price })));
      };
      plot();
      for (const end of ['a', 'b'] as const) {
        const other = end === 'a' ? 'b' : 'a';
        handles.unshift({
          at: () => {
            const ends = trendPoints(next.a, next.b, barTimes)!;
            const shown = ends[next[end].time <= next[other].time ? 0 : 1];
            return { x: chart.timeScale().timeToCoordinate((shown.time + IST_SECONDS) as UTCTimestamp), y: main.priceToCoordinate(shown.price) };
          },
          move: (price, time) => {
            const moved = { time: time ?? next[end].time, price };
            // Both ends on one bar would leave no line.
            next[end] = trendPoints(moved, next[other], barTimes) ? moved : { ...next[end], price };
            plot();
          },
          save,
        });
      }
    });
    if (pending) level(pending.price, '#94a3b8', 'First point', LineStyle.Dotted);

    chart.subscribeClick((event) => {
      if (!tool || !event.point) return;
      const value = main.coordinateToPrice(event.point.y);
      if (value === null) return;
      const price = Math.round(value * 100) / 100;
      if (tool === 'LEVEL') {
        saveLevels([...levels, price]);
        setTool(null);
        return;
      }
      // Past the last bar there is no time to anchor to.
      if (typeof event.time !== 'number') return;
      const point = { time: event.time - IST_SECONDS, price };
      if (tool === 'TEXT') {
        const text = note.current.trim();
        if (!text) return;
        saveDrawings([...drawings, { kind: 'TEXT', a: point, b: point, text }]);
        setTool(null);
        return;
      }
      if (!pending) {
        setPending(point);
        return;
      }
      if (tool !== 'FIB' && point.time === pending.time) return;
      saveDrawings([...drawings, { kind: tool, a: pending, b: point }]);
      setPending(null);
      setTool(null);
    });

    const REACH = 8;
    let held: (typeof handles)[number] | null = null;
    let moved = false;
    const spot = (event: PointerEvent) => {
      const box = el.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const under = ({ x, y }: { x: number; y: number }) =>
      handles.find((h) => {
        const at = h.at();
        return at.y !== null && Math.abs(at.y - y) <= REACH && (at.x === null || Math.abs(at.x - x) <= REACH);
      }) ?? null;
    const grab = (event: PointerEvent) => {
      if (tool || event.button !== 0) return;
      held = under(spot(event));
      if (!held) return;
      moved = false;
      chart.applyOptions({ handleScroll: false, handleScale: false });
      el.setPointerCapture(event.pointerId);
    };
    const drag = (event: PointerEvent) => {
      if (tool) return;
      const at = spot(event);
      if (!held) {
        el.style.cursor = under(at) ? 'grab' : '';
        return;
      }
      const value = main.coordinateToPrice(at.y);
      if (value === null) return;
      const time = chart.timeScale().coordinateToTime(at.x);
      moved = true;
      el.style.cursor = 'grabbing';
      held.move(Math.round(value * 100) / 100, typeof time === 'number' ? time - IST_SECONDS : null);
    };
    const drop = () => {
      if (!held) return;
      const done = held;
      held = null;
      el.style.cursor = '';
      chart.applyOptions({ handleScroll: true, handleScale: true });
      if (moved) done.save();
    };
    el.addEventListener('pointerdown', grab, true);
    el.addEventListener('pointermove', drag);
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);

    // Right after a range or interval change the old bars are still here; their view must not pass to the new ones.
    const dataKey = `${viewKey}|${bars[0].openTime}`;
    if (view.current?.key === dataKey) chart.timeScale().setVisibleLogicalRange(view.current.range);
    else chart.timeScale().fitContent();

    return () => {
      el.removeEventListener('pointerdown', grab, true);
      el.removeEventListener('pointermove', drag);
      el.removeEventListener('pointerup', drop);
      el.removeEventListener('pointercancel', drop);
      const range = chart.timeScale().getVisibleLogicalRange();
      view.current = range ? { key: dataKey, range } : null;
      chartRef.current = null;
      chart.remove();
    };
  }, [candles, setupOverlay, active, intraday, style, viewKey, tool, pending, drawn, shapes]);

  function savePng() {
    const canvas = chartRef.current?.takeScreenshot();
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${viewKey}.png`;
    a.click();
  }

  function fullScreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrapperRef.current?.requestFullscreen();
  }

  return (
    <div ref={wrapperRef} style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, backgroundColor: 'var(--bg-surface)' }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Chart indicators">
        {INDICATORS.filter((name) => (name !== 'VWAP' && name !== 'Day levels') || intraday).map((name) => {
          const on = active.includes(name);
          return (
            <button key={name} type="button" aria-pressed={on} onClick={() => setActive((all) => (on ? all.filter((x) => x !== name) : [...all, name]))} style={pill(on)}>
              {name}
            </button>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="Chart tools">
        {([['LEVEL', 'Draw level'], ['TREND', 'Trend line'], ['FIB', 'Fibonacci'], ['RECT', 'Rectangle'], ['MEASURE', 'Measure'], ['TEXT', 'Text']] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tool === key} style={pill(tool === key)} onClick={() => pickTool(key)}>{label}</button>
        ))}
        {levels.length > 0 && <button type="button" style={pill(false)} onClick={() => saveLevels(levels.slice(0, -1))}>Undo level</button>}
        {levels.length > 0 && <button type="button" style={pill(false)} onClick={() => saveLevels([])}>Clear levels ({levels.length})</button>}
        {drawings.length > 0 && <button type="button" style={pill(false)} onClick={() => saveDrawings(drawings.slice(0, -1))}>Undo drawing</button>}
        {drawings.length > 0 && <button type="button" style={pill(false)} onClick={() => saveDrawings([])}>Clear drawings ({drawings.length})</button>}
        <button type="button" style={pill(false)} onClick={() => chartRef.current?.timeScale().fitContent()}>Fit</button>
        <button type="button" style={pill(false)} onClick={fullScreen}>Full screen</button>
        <button type="button" style={pill(false)} onClick={savePng}>Save PNG</button>
        {tool === 'TEXT' && (
            <input
              aria-label="Note text"
              placeholder="Note text"
              maxLength={60}
              defaultValue={note.current}
              onChange={(e) => { note.current = e.target.value; }}
              style={{ ...pill(false), width: 180 }}
            />
        )}
        {tool && (
          <span style={{ fontSize: '0.75rem', color: colors.textSecondary }}>
            {tool === 'LEVEL'
              ? 'Click the chart at the price to mark.'
              : tool === 'TEXT'
              ? 'Type the note, then click where it goes.'
              : `Click the ${pending ? 'second' : 'first'} point${tool === 'FIB' ? ' (from the start of the move to its end)' : ''}.`}
          </span>
        )}
      </div>
      {candles.length === 0 ? (
        <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textMuted, fontSize: '0.84rem' }}>
          No candles to show.
        </div>
      ) : (
        <div ref={containerRef} style={{ width: '100%', height, flexGrow: 1, cursor: tool ? 'crosshair' : undefined }} />
      )}
    </div>
  );
}
