import { useCallback, useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CandleInterval, MarketCandleDto, SetupItem } from '@atp/types';
import { mobileApiClient } from '../src/lib/secure-api';
import { useLiveMarket } from '../src/lib/live';
import { CandleChart } from '../src/components/CandleChart';
import { MobileErrorBanner, MobileLoader } from '../src/components/MobilePrimitives';
import { Button, Card, Choices, Field, Muted, Row2, Screen, Strong, Toggle, inr, pnlColor, sourceName } from '../src/components/ui';

const DAY = 24 * 60 * 60_000;
const STEP: Record<CandleInterval, number> = {
  [CandleInterval.M1]: 60_000,
  [CandleInterval.M5]: 5 * 60_000,
  [CandleInterval.M15]: 15 * 60_000,
  [CandleInterval.H1]: 60 * 60_000,
  [CandleInterval.D1]: DAY,
};
const LOOKBACK_DAYS: Record<CandleInterval, number> = {
  [CandleInterval.M1]: 1,
  [CandleInterval.M5]: 3,
  [CandleInterval.M15]: 5,
  [CandleInterval.H1]: 20,
  [CandleInterval.D1]: 180,
};

export default function ChartScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ symbol?: string }>();
  const symbol = (params.symbol || 'NIFTY').toUpperCase();
  const { overview } = useLiveMarket();
  const [input, setInput] = useState(symbol);
  const [interval, setInterval_] = useState<CandleInterval>(CandleInterval.D1);
  const [candles, setCandles] = useState<MarketCandleDto[]>([]);
  const [name, setName] = useState('');
  const [meta, setMeta] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<SetupItem | null>(null);
  const [showLevels, setShowLevels] = useState(true);

  useEffect(() => setInput(symbol), [symbol]);

  useEffect(() => {
    let alive = true;
    setSetup(null);
    mobileApiClient
      .listSetups()
      .then((r) => alive && setSetup(r.data.find((s) => s.symbol.split(' ')[0].toUpperCase() === symbol) ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [symbol]);

  const load = useCallback(
    async (alive: () => boolean = () => true) => {
      setError(null);
      try {
        const search = (await mobileApiClient.searchInstruments(symbol)).data;
        const match = search.find((i) => i.symbol.toUpperCase() === symbol) ?? search[0];
        if (!match) throw new Error(`No instrument found for ${symbol}`);
        const to = Math.floor(Date.now() / STEP[interval]) * STEP[interval];
        const res = await mobileApiClient.getInstrumentCandles(match.id, interval, {
          from: new Date(to - LOOKBACK_DAYS[interval] * DAY).toISOString(),
          to: new Date(to).toISOString(),
        });
        if (!alive()) return;
        setName(match.name);
        setCandles(res.data.candles);
        setMeta(`${sourceName(res.data.source)} · ${res.data.label} · ${res.data.candles.length} bars`);
      } catch (err) {
        if (!alive()) return;
        setCandles([]);
        setMeta('');
        setError((err as Error).message);
      } finally {
        if (alive()) setLoading(false);
      }
    },
    [symbol, interval],
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void load(() => alive);
    return () => {
      alive = false;
    };
  }, [load]);

  const live = overview?.indices.find((i) => i.symbol === symbol) ?? overview?.stocks?.find((s) => s.symbol === symbol);

  return (
    <Screen onRefresh={() => load()}>
      <Row2>
        <Field placeholder="Symbol" value={input} onChangeText={setInput} autoCapitalize="characters" autoCorrect={false} onSubmitEditing={() => router.setParams({ symbol: input.trim().toUpperCase() })} />
        <Button small label="Show" disabled={!input.trim()} onPress={() => router.setParams({ symbol: input.trim().toUpperCase() })} />
      </Row2>
      <Card title={symbol} subtitle={name}>
        {live && (
          <Strong color={pnlColor(live.changePercent)}>
            {inr(live.lastPrice)} ({live.changePercent >= 0 ? '+' : ''}{live.changePercent}%)
          </Strong>
        )}
        <Choices<CandleInterval> value={interval} onChange={setInterval_} options={Object.values(CandleInterval).map((v) => ({ value: v, label: v }))} />
        {error && <MobileErrorBanner message={error} onRetry={() => void load()} />}
        {loading ? <MobileLoader label="Loading candles..." /> : <CandleChart candles={candles} levels={setup && showLevels ? { entryMin: setup.entryZone.min, entryMax: setup.entryZone.max, stopLoss: setup.stopLoss, targets: setup.targets } : null} />}
        <Muted>{meta}</Muted>
        {setup && (
          <>
            <Toggle label={`${setup.direction} setup (${setup.score}/100)`} hint="Show entry, stop and target lines" value={showLevels} onChange={setShowLevels} />
            <Muted>
              Entry {inr(setup.entryZone.min)}–{inr(setup.entryZone.max)} · SL {inr(setup.stopLoss)} · Targets {setup.targets.map((t) => inr(t)).join(' / ')}
            </Muted>
          </>
        )}
      </Card>
      <Row2>
        <Button flex label="Paper trade" icon="wallet-outline" onPress={() => router.push(`/paper-trading?symbol=${encodeURIComponent(symbol)}` as never)} />
        <Button flex variant="secondary" label="Size risk" icon="shield-checkmark-outline" onPress={() => router.push('/capital-guard' as never)} />
      </Row2>
    </Screen>
  );
}
