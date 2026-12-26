import { DataFreshness } from '@atp/types';
import { classifyQuoteAge } from './quote-freshness';

const now = new Date('2026-12-26T04:00:00.000Z');

describe('classifyQuoteAge', () => {
  it('is LIVE when the quote is exactly at the age limit', () => {
    expect(classifyQuoteAge(new Date(now.getTime() - 60_000), now, 60)).toBe(DataFreshness.LIVE);
  });
  it('is STALE one millisecond past the limit', () => {
    expect(classifyQuoteAge(new Date(now.getTime() - 60_001), now, 60)).toBe(DataFreshness.STALE);
  });
  it('is STALE when the quote is more than 5 seconds in the future', () => {
    expect(classifyQuoteAge(new Date(now.getTime() + 5_001), now, 60)).toBe(DataFreshness.STALE);
  });
  it('is LIVE when the quote is up to 5 seconds in the future', () => {
    expect(classifyQuoteAge(new Date(now.getTime() + 5_000), now, 60)).toBe(DataFreshness.LIVE);
  });
});
