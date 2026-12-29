import { SetupItem, SetupStatus, setupRecord } from '@atp/types';

const item = (status: SetupStatus) => ({ status } as SetupItem);

describe('setupRecord', () => {
  it('groups setups and measures how often a finished, activated one reached its target', () => {
    const record = setupRecord(
      [SetupStatus.TRIGGERED, SetupStatus.TARGET_1_REACHED, SetupStatus.STOP_REACHED, SetupStatus.STOP_REACHED, SetupStatus.INVALIDATED, SetupStatus.EXPIRED].map(item),
    );

    expect(record.running).toHaveLength(1);
    expect(record.targetHit).toHaveLength(1);
    expect(record.failed).toHaveLength(3);
    expect(record.expired).toHaveLength(1);
    // 1 target against 2 stops: a setup that never activated was not a trade.
    expect(record).toMatchObject({ decided: 3, successPercent: 33 });
  });

  it('has no success rate before anything is decided', () => {
    expect(setupRecord([item(SetupStatus.EXPIRED)])).toMatchObject({ decided: 0, successPercent: null });
  });
});
