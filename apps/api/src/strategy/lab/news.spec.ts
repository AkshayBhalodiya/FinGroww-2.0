import { LabSignalDto, LabStrategyResultDto } from '@atp/types';
import { labNews } from './news';

const result = (tradable: boolean) => ({ id: 'M', name: 'Momentum', tradable, reasons: ['Lost money'] }) as LabStrategyResultDto;
const signal = (symbol: string) => ({ strategyId: 'M', symbol, barDate: '2026-01-05' }) as LabSignalDto;

describe('lab news', () => {
  it('reports a strategy leaving auto-trade and only the signals not already sent', () => {
    const news = labNews({ results: [result(true)], signals: [signal('A')] }, { results: [result(false)], signals: [signal('A'), signal('B')] });
    expect(news.map((n) => n.message)).toEqual([expect.stringContaining('out of auto-trade'), '1 new: B']);
  });

  it('is quiet when nothing changed', () => {
    const same = { results: [result(true)], signals: [signal('A')] };
    expect(labNews(same, same)).toEqual([]);
  });
});
