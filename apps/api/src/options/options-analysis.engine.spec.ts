import { DataFreshness, OptionChainSnapshotDto, SetupDirection } from '@atp/types';
import { analyzeIndexOptionContract } from './options-analysis.engine';

function makeChain(overrides: Partial<OptionChainSnapshotDto> = {}): OptionChainSnapshotDto {
  const futureExpiry = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  return {
    underlying: 'NIFTY',
    spotPrice: 25250,
    expiry: futureExpiry,
    pcr: 1.05,
    maxPain: 25200,
    freshness: DataFreshness.DELAYED,
    source: 'NSE_OPTION_CHAIN',
    timestamp: new Date().toISOString(),
    strikes: [
      {
        strike: 25200,
        ce: {
          ltp: 195,
          bid: 194,
          ask: 196,
          oi: 120_000,
          changeInOi: 5_000,
          volume: 45_000,
          iv: 13.4,
          greeks: { delta: 0.56, gamma: 0.001, theta: -4.2, vega: 8.5, source: 'BLACK_SCHOLES_MODEL', calculatedAt: new Date().toISOString() },
        },
        pe: {
          ltp: 140,
          bid: 139,
          ask: 141,
          oi: 95_000,
          changeInOi: 3_000,
          volume: 30_000,
          iv: 13.8,
          greeks: { delta: -0.44, gamma: 0.001, theta: -4.0, vega: 8.5, source: 'BLACK_SCHOLES_MODEL', calculatedAt: new Date().toISOString() },
        },
      },
    ],
    ...overrides,
  };
}

describe('OptionsAnalysisEngine', () => {
  it('resolves valid liquid NIFTY CE contract and separates underlying vs option analysis', () => {
    const res = analyzeIndexOptionContract(makeChain(), {
      underlying: 'NIFTY',
      direction: SetupDirection.BUY,
    });

    expect(res.accepted).toBe(true);
    expect(res.rejectionReason).toBeNull();
    expect(res.underlyingAnalysis.symbol).toBe('NIFTY');
    expect(res.optionContractAnalysis).not.toBeNull();
    expect(res.optionContractAnalysis!.contractSymbol).toBe('NIFTY 25200 CE');
    expect(res.optionContractAnalysis!.lotSize).toBe(25);
    expect(res.optionContractAnalysis!.optionStopLoss).toBeLessThan(res.optionContractAnalysis!.ltp);
    expect(res.optionContractAnalysis!.optionTargets[0]).toBeGreaterThan(res.optionContractAnalysis!.ltp);
  });

  it('rejects missing contracts without creating synthetic contracts', () => {
    const res = analyzeIndexOptionContract(makeChain({ strikes: [] }), {
      underlying: 'NIFTY',
      direction: SetupDirection.BUY,
    });

    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toContain('MISSING_CONTRACT');
    expect(res.optionContractAnalysis).toBeNull();
  });

  it('rejects stale option-chain data', () => {
    const oldTs = new Date(Date.now() - 60 * 60_000).toISOString();
    const res = analyzeIndexOptionContract(makeChain({ freshness: DataFreshness.STALE, timestamp: oldTs }), {
      underlying: 'BANKNIFTY',
      direction: SetupDirection.SELL,
    });

    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toContain('STALE_OPTION_CHAIN');
    expect(res.optionContractAnalysis).toBeNull();
  });

  it('rejects invalid or expired expiry', () => {
    const res = analyzeIndexOptionContract(makeChain({ expiry: '2020-01-01' }), {
      underlying: 'NIFTY',
      direction: SetupDirection.BUY,
    });

    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toContain('INVALID_EXPIRY');
    expect(res.optionContractAnalysis).toBeNull();
  });

  it('rejects illiquid contracts and wide bid-ask spreads', () => {
    const chain = makeChain();
    chain.strikes[0].ce!.volume = 10;
    chain.strikes[0].ce!.oi = 50;
    const illiquid = analyzeIndexOptionContract(chain, {
      underlying: 'NIFTY',
      direction: SetupDirection.BUY,
    });
    expect(illiquid.accepted).toBe(false);
    expect(illiquid.rejectionReason).toContain('ILLIQUID_CONTRACT');

    const wideChain = makeChain();
    wideChain.strikes[0].ce!.bid = 100;
    wideChain.strikes[0].ce!.ask = 130;
    const wide = analyzeIndexOptionContract(wideChain, {
      underlying: 'NIFTY',
      direction: SetupDirection.BUY,
    });
    expect(wide.accepted).toBe(false);
    expect(wide.rejectionReason).toContain('WIDE_SPREAD');
  });
});
