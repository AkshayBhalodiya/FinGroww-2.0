import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isMarketOpen } from './market-hours';

describe('isMarketOpen (IST)', () => {
  it('returns true during NSE cash session on a weekday', () => {
    // 2026-12-28 is Monday; 10:00 IST = 04:30 UTC
    assert.equal(isMarketOpen(new Date('2026-12-28T04:30:00.000Z')), true);
  });

  it('returns true at exact open (09:15 IST) and close (15:30 IST)', () => {
    assert.equal(isMarketOpen(new Date('2026-12-28T03:45:00.000Z')), true);
    assert.equal(isMarketOpen(new Date('2026-12-28T10:00:00.000Z')), true);
  });

  it('returns false before 09:15 IST and after 15:30 IST', () => {
    assert.equal(isMarketOpen(new Date('2026-12-28T03:44:00.000Z')), false);
    assert.equal(isMarketOpen(new Date('2026-12-28T10:01:00.000Z')), false);
  });

  it('returns false on Saturday and Sunday', () => {
    // 2026-12-26 is Saturday, 2026-12-27 is Sunday
    assert.equal(isMarketOpen(new Date('2026-12-26T05:00:00.000Z')), false);
    assert.equal(isMarketOpen(new Date('2026-12-27T05:00:00.000Z')), false);
  });
});
