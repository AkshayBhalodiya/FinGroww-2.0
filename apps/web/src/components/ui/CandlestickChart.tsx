'use client';

import React, { useEffect, useRef } from 'react';
import { CandlestickSeries, ColorType, HistogramSeries, UTCTimestamp, createChart } from 'lightweight-charts';
import { MarketCandleDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';

export function CandlestickChart({
  candles,
  height = 340,
}: {
  candles: MarketCandleDto[];
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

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
        color: c.close >= c.open ? 'rgba(45, 212, 160, 0.32)' : 'rgba(248, 113, 113, 0.32)',
      })),
    );

    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0) chart.applyOptions({ width: el.clientWidth });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [candles, height]);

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

  return <div ref={containerRef} style={{ width: '100%', height }} />;
}
