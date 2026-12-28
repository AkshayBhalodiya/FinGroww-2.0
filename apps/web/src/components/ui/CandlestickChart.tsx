'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CandlestickSeries, ColorType, HistogramSeries, LineSeries, LineStyle, UTCTimestamp, createChart } from 'lightweight-charts';
import { MarketCandleDto, ema, rsi, supertrend, vwap } from '@atp/types';
import { colors } from '@atp/ui-tokens';

export interface ChartSetupOverlay {
  direction: 'BUY' | 'SELL';
  entryMin: number;
  entryMax: number;
  stopLoss: number;
  targets: number[];
}

const INDICATORS = ['EMA 20', 'EMA 50', 'VWAP', 'Supertrend', 'RSI'] as const;
type Indicator = (typeof INDICATORS)[number];

export function CandlestickChart({
  candles,
  height = 340,
  setupOverlay = null,
}: {
  candles: MarketCandleDto[];
  height?: number;
  setupOverlay?: ChartSetupOverlay | null;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState<Indicator[]>([]);
  // VWAP restarts every session, so it only means something on intraday bars.
  const intraday = candles.length > 1 && Date.parse(candles[1].openTime) - Date.parse(candles[0].openTime) < 20 * 60 * 60_000;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    const chart = createChart(el, {
      width: el.clientWidth || 640,
      height,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: colors.textSecondary,
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.08)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.08)' },
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: colors.borderSubtle,
      },
      rightPriceScale: {
        borderColor: colors.borderSubtle,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: colors.bullish,
      downColor: colors.bearish,
      borderVisible: false,
      wickUpColor: colors.bullish,
      wickDownColor: colors.bearish,
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    const deduped = new Map<number, MarketCandleDto>();
    for (const c of candles) {
      const ts = Math.floor(new Date(c.openTime).getTime() / 1000);
      if (Number.isFinite(ts)) deduped.set(ts, c);
    }
    const sorted = [...deduped.entries()].sort((a, b) => a[0] - b[0]);

    candleSeries.setData(
      sorted.map(([time, c]) => ({
        time: time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );
    volumeSeries.setData(
      sorted.map(([time, c]) => ({
        time: time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(76, 195, 138, 0.32)' : 'rgba(229, 72, 77, 0.32)',
      })),
    );

    const bars = sorted.map(([, c]) => c);
    const times = sorted.map(([time]) => time as UTCTimestamp);
    const line = (values: Array<number | null>, color: string, title: string, pane = 0) => {
      const series = chart.addSeries(LineSeries, { color, lineWidth: 1, title, priceLineVisible: false, lastValueVisible: false }, pane);
      series.setData(values.flatMap((value, i) => (value === null ? [] : [{ time: times[i], value }])));
      return series;
    };
    const closes = bars.map((c) => c.close);
    if (active.includes('EMA 20')) line(ema(closes, 20), '#f5b942', 'EMA 20');
    if (active.includes('EMA 50')) line(ema(closes, 50), '#a78bfa', 'EMA 50');
    if (active.includes('VWAP') && intraday) line(vwap(bars), '#38bdf8', 'VWAP');
    if (active.includes('Supertrend')) {
      const trend = supertrend(bars);
      const series = chart.addSeries(LineSeries, { lineWidth: 2, title: 'Supertrend', priceLineVisible: false, lastValueVisible: false });
      series.setData(trend.flatMap((p, i) => (p ? [{ time: times[i], value: p.value, color: p.up ? colors.bullish : colors.bearish }] : [])));
    }
    if (active.includes('RSI')) {
      const series = line(rsi(closes), '#e879f9', 'RSI 14', 1);
      for (const level of [30, 70]) series.createPriceLine({ price: level, color: 'rgba(148, 163, 184, 0.5)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' });
    }

    if (setupOverlay) {
      const entryMid = Math.round(((setupOverlay.entryMin + setupOverlay.entryMax) / 2) * 100) / 100;
      candleSeries.createPriceLine({
        price: entryMid,
        color: '#3b82f6',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `${setupOverlay.direction} Entry`,
      });
      candleSeries.createPriceLine({
        price: setupOverlay.stopLoss,
        color: '#e5484d',
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: 'SL',
      });
      setupOverlay.targets.slice(0, 3).forEach((t, idx) => {
        candleSeries.createPriceLine({
          price: t,
          color: '#4cc38a',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `T${idx + 1}`,
        });
      });
    }

    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0) chart.applyOptions({ width: el.clientWidth });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [candles, height, setupOverlay, active, intraday]);

  if (candles.length === 0) {
    return (
      <div
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: colors.textMuted,
          fontSize: '0.84rem',
        }}
      >
        Loading real OHLCV candles...
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Chart indicators">
        {INDICATORS.filter((name) => name !== 'VWAP' || intraday).map((name) => {
          const on = active.includes(name);
          return (
            <button
              key={name}
              type="button"
              aria-pressed={on}
              onClick={() => setActive((all) => (on ? all.filter((x) => x !== name) : [...all, name]))}
              style={{
                height: 28,
                padding: '0 10px',
                borderRadius: 999,
                fontSize: '0.75rem',
                border: '1px solid ' + (on ? colors.brandPrimary : colors.borderSubtle),
                backgroundColor: on ? 'var(--bg-elevated)' : 'transparent',
                color: on ? colors.textPrimary : colors.textSecondary,
              }}
            >
              {name}
            </button>
          );
        })}
      </div>
      <div ref={containerRef} style={{ width: '100%', height }} />
    </div>
  );
}
