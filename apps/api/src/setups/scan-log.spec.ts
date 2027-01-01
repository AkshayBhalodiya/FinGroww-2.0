import { SetupsService } from './setups.service';

describe('scan activity log', () => {
  it('reads the last thirty scans from the database, oldest first', async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 31, 5, minute));
    const newestFirst = [2, 1].map((minute) => ({ at: at(minute), scanned: 200, found: minute, rejected: 0, _id: minute }));
    const limit = jest.fn(async () => newestFirst);
    const sort = jest.fn(() => ({ limit }));
    const service = new SetupsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      { find: () => ({ sort }) } as never,
    );

    expect(await service.recentScans()).toEqual([
      { at: at(1), scanned: 200, found: 1, rejected: 0 },
      { at: at(2), scanned: 200, found: 2, rejected: 0 },
    ]);
    expect(sort).toHaveBeenCalledWith({ at: -1 });
    expect(limit).toHaveBeenCalledWith(30);
  });
});
