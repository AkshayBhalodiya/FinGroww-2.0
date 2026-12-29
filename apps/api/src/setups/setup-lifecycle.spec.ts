import { SetupCategory, SetupDirection, SetupStatus } from '@atp/types';
import { evaluateSetup } from './setup-lifecycle';

const created = new Date('2026-06-15T04:00:00Z');
const minutes = (n: number) => new Date(created.getTime() + n * 60_000);
const bar = (n: number, low: number, high: number) => ({ time: minutes(n * 15), open: low, high, low, close: high });
const buy = {
  direction: SetupDirection.BUY,
  category: SetupCategory.STOCKS,
  entryZone: { min: 995, max: 1005 },
  stopLoss: 970,
  targets: [1045, 1080],
  createdAt: created,
  validUntil: minutes(24 * 60),
};
const run = (bars: ReturnType<typeof bar>[], now = minutes(120), setup = buy) => evaluateSetup(setup, bars, now);

describe('evaluateSetup', () => {
  it('waits while price has not reached the entry zone', () => {
    expect(run([bar(1, 1010, 1020)])).toEqual({ status: SetupStatus.ACTIVE });
  });

  it('is activated when price enters the zone', () => {
    expect(run([bar(1, 1010, 1020), bar(2, 1000, 1012)])).toEqual({ status: SetupStatus.TRIGGERED, activatedAt: minutes(30) });
  });

  it('fails when the stop is hit after activation', () => {
    const res = run([bar(1, 998, 1006), bar(2, 965, 999)]);
    expect(res).toMatchObject({ status: SetupStatus.STOP_REACHED, activatedAt: minutes(15), closedAt: minutes(30) });
    expect(res.reason).toContain('stop ₹970');
  });

  it('succeeds at the first target after activation', () => {
    expect(run([bar(1, 998, 1006), bar(2, 1004, 1050)])).toMatchObject({ status: SetupStatus.TARGET_1_REACHED, closedAt: minutes(30) });
  });

  it('counts the stop when one bar touches both stop and target', () => {
    expect(run([bar(1, 998, 1006), bar(2, 960, 1050)]).status).toBe(SetupStatus.STOP_REACHED);
  });

  it('is invalid when price gaps under the stop before the entry', () => {
    const res = run([bar(1, 950, 960)]);
    expect(res.status).toBe(SetupStatus.INVALIDATED);
    expect(res.activatedAt).toBeUndefined();
  });

  it('is invalid when price reaches the target without coming to the entry', () => {
    expect(run([bar(1, 1030, 1050)]).status).toBe(SetupStatus.INVALIDATED);
  });

  it('expires when the entry never comes in time', () => {
    expect(run([bar(1, 1010, 1020)], minutes(25 * 60))).toMatchObject({ status: SetupStatus.EXPIRED, closedAt: buy.validUntil });
  });

  it('does not activate on a bar after the validity ended', () => {
    expect(run([bar(100, 998, 1006)], minutes(26 * 60)).status).toBe(SetupStatus.EXPIRED);
  });

  it('ignores bars from before the setup was published', () => {
    expect(run([bar(-2, 900, 999)])).toEqual({ status: SetupStatus.ACTIVE });
  });

  it('closes an activated setup that reaches neither level in 21 days', () => {
    expect(run([bar(1, 998, 1006)], minutes(22 * 24 * 60)).status).toBe(SetupStatus.EXPIRED);
  });

  it('does not call a split or bonus a failure', () => {
    const res = run([bar(1, 998, 1006), bar(2, 495, 505)]);
    expect(res.status).toBe(SetupStatus.EXPIRED);
    expect(res.reason).toContain('split or bonus');
  });

  it('mirrors the levels for a sell setup', () => {
    const sell = { ...buy, direction: SetupDirection.SELL, stopLoss: 1030, targets: [955] };
    expect(run([bar(1, 998, 1006), bar(2, 950, 997)], minutes(120), sell).status).toBe(SetupStatus.TARGET_1_REACHED);
    expect(run([bar(1, 998, 1006), bar(2, 1001, 1035)], minutes(120), sell).status).toBe(SetupStatus.STOP_REACHED);
  });
});
