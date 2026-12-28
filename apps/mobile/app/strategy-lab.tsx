import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { LabStrategyResultDto, StrategyLabDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { Button, Card, Choices, dateTime, Metrics, Muted, Notice, Screen, SignInGate, Strong, useSession } from '../src/components/ui';

type Horizon = LabStrategyResultDto['horizon'];

/** Net result per trade when each trade risks ₹1,000. */
const perTrade = (r: number) => `${r < 0 ? '−' : '+'}₹${Math.abs(Math.round(r * 1000)).toLocaleString('en-IN')}`;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const tone = (r: number) => (r > 0 ? colors.bullish : colors.bearish);

export default function StrategyLabScreen() {
  const signedIn = useSession();
  const [data, setData] = useState<StrategyLabDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<Horizon>('SWING');

  const load = useCallback(async () => {
    try {
      setData((await mobileApiClient.getStrategyLab()).data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) void load();
    }, [signedIn, load]),
  );

  useEffect(() => {
    if (!data?.running) return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [data?.running, load]);

  const run = async () => {
    try {
      setData((await mobileApiClient.runStrategyLab()).data);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Screen onRefresh={load}>
      <SignInGate signedIn={signedIn} what="the Strategy Lab">
        <Card title="Strategy Lab" subtitle="Real prices, after charges. Auto-trade uses only those that made money in both periods and beat holding NIFTY. Past results do not promise future profit.">
          {error ? <Notice tone="error">{error}</Notice> : null}
          {data?.error ? <Notice tone="error">{data.error}</Notice> : null}
          <Muted>{data?.ranAt ? `Last run ${dateTime(data.ranAt)} on ${data.symbols} stocks` : 'Not run yet. It takes a few minutes.'}</Muted>
          <Button label={data?.running ? 'Testing strategies...' : 'Run test now'} onPress={run} disabled={!data || data.running} />
        </Card>
        {data && data.results.length > 0 ? (
          <>
            <Card title="Signals to act on" subtitle="From passed strategies only">
              {data.signals.length === 0 ? (
                <Muted>No signal today. Some strategies only signal at the start of a month.</Muted>
              ) : (
                data.signals.map((s) => (
                  <Muted key={`${s.strategyId}-${s.symbol}`}>
                    {s.symbol} · {s.strategyName} · close ₹{s.close.toFixed(2)} · stop ₹{s.stop.toFixed(2)}
                  </Muted>
                ))
              )}
            </Card>
            <Choices
              options={[
                { value: 'INTRADAY', label: 'Intraday' },
                { value: 'SWING', label: 'Swing' },
                { value: 'LONG_TERM', label: 'Long term' },
              ]}
              value={horizon}
              onChange={setHorizon}
            />
            {data.results
              .filter((r) => r.horizon === horizon)
              .map((r) => (
                <Card key={r.id} title={r.name} subtitle={r.rules}>
                  <Strong color={r.passed ? colors.bullish : colors.bearish}>
                    {r.tradable ? 'Passed · in auto-trade' : r.passed ? 'Passed' : 'Not proven'}
                    {r.id === 'AI_SCANNER' ? ' · auto-trade still uses it' : ''}
                  </Strong>
                  <Metrics
                    items={[
                      { label: 'Win rate', value: `${r.all.winRate}%` },
                      { label: 'Per trade', value: perTrade(r.all.avgR), color: tone(r.all.avgR) },
                      { label: `Since ${r.splitDate.slice(0, 7)}`, value: perTrade(r.newer.avgR), color: tone(r.newer.avgR) },
                      { label: 'Profit factor', value: String(r.all.profitFactor ?? '—') },
                    ]}
                  />
                  {!r.passed ? <Muted>{r.reasons.join('. ')}</Muted> : null}
                  {r.portfolio ? (
                    <>
                      <Strong>₹1,00,000 since {r.portfolio.from}</Strong>
                      <Metrics
                        items={[
                          { label: 'This strategy', value: rupees(r.portfolio.finalValue) },
                          { label: 'NIFTY held', value: rupees(r.portfolio.niftyFinalValue) },
                          { label: 'Worst fall', value: `${r.portfolio.maxDrawdownPercent}%` },
                          { label: 'NIFTY worst', value: `${r.portfolio.niftyMaxDrawdownPercent}%` },
                        ]}
                      />
                    </>
                  ) : null}
                  {r.portfolio && r.portfolio.finalValue < r.portfolio.niftyFinalValue ? (
                    <Muted color={colors.bearish}>Made less than simply holding NIFTY.</Muted>
                  ) : null}
                  {r.years && r.years.length > 1 ? (
                    <Muted>{r.years.map((y) => `${y.year} ${perTrade(y.avgR)}`).join('  ·  ')}</Muted>
                  ) : null}
                </Card>
              ))}
            <Muted>
              Per trade is the average net result when each trade risks ₹1,000. The test uses today's F&O stocks, so
              long-term results look better than they would have been.
            </Muted>
          </>
        ) : null}
      </SignInGate>
    </Screen>
  );
}
