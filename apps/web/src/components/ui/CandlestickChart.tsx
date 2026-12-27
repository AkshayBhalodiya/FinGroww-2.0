'use client';

import React, { useEffect, useRef } from 'react';
import { CandlestickSeries, ColorType, HistogramSeries, LineStyle, UTCTimestamp, createChart } from 'lightweight-charts';
import { MarketCandleDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';

export interface ChartSetupOverlay {
  direction: 'BUY' | 'SELL';
  entryMin: number;
  entryMax: number;
  stopLoss: number;
  targets: number[];
}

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
  }, [candles, height, setupOverlay]);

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
