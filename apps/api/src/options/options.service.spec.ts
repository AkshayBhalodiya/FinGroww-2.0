import { DataFreshness, OptionType, SetupDirection } from '@atp/types';
import { OptionsService } from './options.service';

describe('OptionsService', () => {
  const service = new OptionsService();

  it('labels the synthetic option chain SIMULATED, not DELAYED', () => {
    expect(service.getChain().freshness).toBe(DataFreshness.SIMULATED);
    expect(service.getChain().label).toBe('SIMULATED');
  });

  it('keeps an unknown underlying SIMULATED, never LIVE or DELAYED (Review Focus 4)', () => {
    const chain = service.getChain('NOTAREALSYMBOL');
    expect(chain.freshness).toBe(DataFreshness.SIMULATED);
    expect(chain.label).toBe('SIMULATED');
  });

  it('computes Black-Scholes Greeks with valid delta bounds and metadata', () => {
    const ce = service.calculateGreeks({
      spot: 24500,
      strike: 24500,
      daysToExpiry: 10,
      ivPercent: 14,
      optionType: OptionType.CE,
    });
    expect(ce.delta).toBeGreaterThan(0.4);
    expect(ce.delta).toBeLessThan(0.7);
    expect(ce.gamma).toBeGreaterThan(0);
    expect(ce.theta).toBeLessThan(0);
    expect(ce.source).toBe('BLACK_SCHOLES_MODEL');

    const pe = service.calculateGreeks({
      spot: 24500,
      strike: 24500,
      daysToExpiry: 10,
      ivPercent: 14,
      optionType: OptionType.PE,
    });
    expect(pe.delta).toBeLessThan(0);
    expect(pe.delta).toBeGreaterThan(-0.7);
  });

  it('computes bull call spread payoff, max profit, max loss, and breakeven', () => {
    const payoff = service.calculatePayoff(
      [
        { optionType: OptionType.CE, side: SetupDirection.BUY, strike: 24400, premium: 160, lots: 1, lotSize: 75 },
        { optionType: OptionType.CE, side: SetupDirection.SELL, strike: 24600, premium: 70, lots: 1, lotSize: 75 },
      ],
      24500,
    );

    expect(payoff.netPremium).toBe(-6750);
    expect(payoff.maxLoss).toBe(-6750);
    expect(payoff.maxProfit).toBe(8250);
    expect(payoff.breakevens.length).toBe(1);
    expect(payoff.breakevens[0]).toBeGreaterThan(24400);
    expect(payoff.breakevens[0]).toBeLessThan(24600);
  });

  it('flags uncovered short calls as UNLIMITED risk with a warning', () => {
    const payoff = new OptionsService().calculatePayoff(
      [{ optionType: OptionType.CE, strike: 24500, premium: 100, lots: 1, lotSize: 75, side: SetupDirection.SELL }],
      24500,
    );
    expect(payoff.maxLoss).toBe('UNLIMITED');
    expect(payoff.warnings?.some((w) => w.includes('unlimited'))).toBe(true);
  });

  it('builds a MIDCPNIFTY chain from its own index level, on 25-point strikes', async () => {
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockImplementation(async () => ({ ok: true, json: async () => ({ chart: { result: [{ meta: { regularMarketPrice: 14190 } }] } }) }));
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      const chain = await new OptionsService().getLiveOrSimulatedChain('MIDCPNIFTY');
      expect(fetchMock.mock.calls.map((c) => String(c[0])).join()).toContain('NIFTY_MID_SELECT.NS');
      expect(chain.strikes.map((r) => r.strike)).toContain(14200);
      expect(chain.strikes.map((r) => r.strike)).toContain(14225);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it.each([['FINNIFTY', 60], ['MIDCPNIFTY', 120]])('lists %s contracts in lots of %i', (underlying, lot) => {
    expect(new OptionsService().getContracts(underlying).contracts.every((c) => c.lotSize === lot)).toBe(true);
  });

  it('lists upcoming Thursday expiries and rejects bad input', () => {
    const svc = new OptionsService();
    const res = svc.getContracts('nifty');
    expect(res.expiries).toHaveLength(4);
    expect(res.expiries.every((e) => new Date(e).getUTCDay() === 4)).toBe(true);
    expect(res.contracts.every((c) => c.lotSize === 75)).toBe(true);
    expect(() => svc.getContracts('bad symbol!')).toThrow();
    expect(() => svc.getContracts('NIFTY', '31-12-2026')).toThrow();
  });

  it('computes max pain, support/resistance and most-active OI from the chain', () => {
    const chain = service.getChain('NIFTY');
    expect(chain.strikes.length).toBe(17);
    expect(chain.strikes.map((r) => r.strike)).toContain(chain.maxPain);
    const a = chain.analytics!;
    expect(a.support).toHaveLength(2);
    expect(a.resistance).toHaveLength(2);
    expect(a.support[0]).toBeLessThanOrEqual(chain.spotPrice);
    expect(a.resistance[0]).toBeGreaterThanOrEqual(chain.spotPrice);
    expect(a.mostActiveOi[0].totalOi).toBeGreaterThanOrEqual(a.mostActiveOi[1].totalOi);
    expect(chain.pcr).toBeCloseTo(a.totalPeOi / a.totalCeOi, 1);
    expect(chain.expiries!.length).toBe(4);
  });

  it('max pain minimises writer payout on a hand-built chain', () => {
    const q = (oi: number) => ({ ltp: 1, bid: 1, ask: 1, oi, changeInOi: 0, volume: 0, iv: 10, greeks: {} as never });
    const rows = [100, 110, 120].map((strike, i) => ({ strike, ce: q([10, 50, 10][i]), pe: q([10, 50, 10][i]) }));
    expect(OptionsService.computeMaxPain(rows)).toBe(110);
  });

  it('builds futures movers from each index quote and its previous close', async () => {
    const closes: Record<string, [number, number]> = {
      '^NSEI': [25250, 25000],
      '^NSEBANK': [50490, 51000],
      'NIFTY_FIN_SERVICE.NS': [24875, 25000],
    };
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
      const quote = closes[decodeURIComponent(String(url).split('/chart/')[1].split('?')[0])];
      if (!quote) return { ok: false } as Response;
      return { ok: true, json: async () => ({ chart: { result: [{ meta: { regularMarketPrice: quote[0], chartPreviousClose: quote[1] } }] } }) } as Response;
    });
    const movers = await service.getFutureMovers();
    fetchSpy.mockRestore();
    expect(movers.gainers.map((m) => m.underlying)).toEqual(['NIFTY']);
    expect(movers.losers.map((m) => [m.underlying, m.changePercent])).toEqual([['BANKNIFTY', -1], ['FINNIFTY', -0.5]]);
  });
});
