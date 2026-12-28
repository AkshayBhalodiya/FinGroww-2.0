import { LabSignalDto, LabStrategyResultDto } from '@atp/types';

interface Report {
  results: LabStrategyResultDto[];
  signals: LabSignalDto[];
}

const key = (s: LabSignalDto) => `${s.strategyId}-${s.symbol}-${s.barDate}`;

/** What changed between two runs that a user would want to hear about. */
export function labNews(previous: Report, current: Report): Array<{ title: string; message: string }> {
  const news: Array<{ title: string; message: string }> = [];
  for (const r of current.results) {
    const before = previous.results.find((p) => p.id === r.id);
    if (!before || before.tradable === r.tradable) continue;
    news.push({
      title: `Strategy Lab: ${r.name}`,
      message: r.tradable ? 'Now passes the test and is used by auto-trade.' : `No longer passes and is out of auto-trade. ${r.reasons.join('. ')}`,
    });
  }
  const seen = new Set(previous.signals.map(key));
  const added = current.signals.filter((s) => !seen.has(key(s)));
  if (added.length) {
    const names = added.slice(0, 8).map((s) => s.symbol).join(', ');
    news.push({ title: 'Strategy Lab signals', message: `${added.length} new: ${names}${added.length > 8 ? '…' : ''}` });
  }
  return news;
}
