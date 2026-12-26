'use client';

import { useEffect, useState } from 'react';
import { CoachWeeklyReviewDto, UserGoalDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function CoachPage() {
  const [review, setReview] = useState<CoachWeeklyReviewDto | null>(null);
  const [goals, setGoals] = useState<UserGoalDto[]>([]);
  const [title, setTitle] = useState('Complete pre-trade checklist on 100% of setups');
  const [error, setError] = useState<string | null>(null);

  function load() {
    Promise.all([apiClient.getCoachWeeklyReview(), apiClient.getCoachInsights()])
      .then(([r, i]) => {
        setReview(r.data);
        setGoals(i.data.goals);
      })
      .catch((err) => setError((err as Error).message));
  }

  useEffect(() => {
    load();
  }, []);

  async function onCreateGoal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.createCoachGoal(title, '100% checklist adherence');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Card title="AI Trading Coach — Weekly Review" subtitle={review?.disclaimer ?? 'Loading review...'}>
        {error && <ErrorState message={error} />}
        {review && (
          <div style={{ display: 'grid', gap: 8 }}>
            <div>Trades (7d): <strong>{review.totalTrades}</strong> • Win Rate: <strong>{review.winRatePercent}%</strong> • Net P&L: <strong>₹{review.netPnl}</strong></div>
            <ul style={{ margin: 0, paddingLeft: 18, color: colors.textSecondary }}>
              {review.observations.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card title="Process Goals">
        <form onSubmit={onCreateGoal} style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1, padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
            Add Goal
          </button>
        </form>
        {goals.map((g) => (
          <div key={g.id} style={{ padding: 8, borderBottom: `1px solid ${colors.borderSubtle}` }}>
            {g.title} — <span style={{ color: colors.textSecondary }}>{g.targetMetric}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}
