import { Types } from 'mongoose';
import { SetupDirection } from '@atp/types';
import { JournalService } from './journal.service';

describe('JournalService.exportCsv', () => {
  it('neutralises spreadsheet formulas and escapes quotes', async () => {
    const doc = {
      _id: new Types.ObjectId(),
      symbol: 'TCS',
      direction: SetupDirection.BUY,
      entryPrice: 100,
      exitPrice: 110,
      quantity: 1,
      charges: 0,
      notes: '=HYPERLINK("http://evil","x")',
      createdAt: new Date('2026-12-23T00:00:00Z'),
    };
    const model = { find: () => ({ sort: () => Promise.resolve([doc]) }) };
    const svc = new JournalService(model as never);
    const out = await svc.exportCsv(new Types.ObjectId().toString());
    expect(out.contentType).toBe('text/csv');
    expect(out.content).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(out.content.split('\n')).toHaveLength(2);
  });
});
