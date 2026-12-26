'use client';

import { useEffect, useState } from 'react';
import { AcademyCourseDto, AcademyLessonDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { Ring } from '../../components/ui/Charts';
import { apiClient } from '../../lib/api';

export default function AcademyPage() {
  const [courses, setCourses] = useState<AcademyCourseDto[] | null>(null);
  const [open, setOpen] = useState<{ courseId: string; lessonId: string } | null>(null);
  const [feedback, setFeedback] = useState<{ lessonId: string; correct: boolean; correctIndex: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient.listAcademyCourses().then((r) => setCourses(r.data)).catch((e) => setError((e as Error).message));
  }, []);

  async function answer(lesson: AcademyLessonDto, idx?: number) {
    setError(null);
    try {
      const res = (await apiClient.answerAcademyLesson(lesson.id, idx)).data;
      setFeedback({ lessonId: lesson.id, correct: res.correct, correctIndex: res.correctIndex });
      setCourses((cur) => cur?.map((c) => (c.id === res.course.id ? res.course : c)) ?? cur);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {error && <ErrorState message={error} />}
      {!courses && !error && <LoadingState label="Loading academy..." />}
      {courses && courses.length > 0 && (
        <Card title="Your learning progress" subtitle="Completed lessons per course">
          <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
            {courses.map((c) => (
              <div key={c.id} style={{ textAlign: 'center', maxWidth: 150 }}>
                <Ring value={c.progressPercent} label={c.completedLessons + '/' + c.totalLessons + ' LESSONS'} color={c.progressPercent === 100 ? colors.bullish : colors.brandPrimary} />
                <div style={{ fontSize: '0.8rem', color: colors.textSecondary }}>{c.title}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
      {courses?.map((c) => (
        <Card key={c.id} title={c.title} subtitle={`${c.level} · ${c.description}`}>
          <div style={{ height: 6, borderRadius: 3, backgroundColor: colors.bgElevated, marginBottom: 6 }}>
            <div style={{ width: `${c.progressPercent}%`, height: 6, borderRadius: 3, backgroundColor: colors.bullish }} />
          </div>
          <div style={{ color: colors.textSecondary, fontSize: '0.8rem', marginBottom: 10 }}>{c.completedLessons}/{c.totalLessons} lessons · {c.progressPercent}%</div>
          {c.lessons.map((l) => {
            const isOpen = open?.lessonId === l.id;
            return (
              <div key={l.id} style={{ borderTop: `1px solid ${colors.borderSubtle}`, padding: '10px 0' }}>
                <button onClick={() => { setOpen(isOpen ? null : { courseId: c.id, lessonId: l.id }); setFeedback(null); }} style={{ background: 'none', border: 'none', color: colors.textPrimary, cursor: 'pointer', width: '100%', textAlign: 'left', display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                  <span>{l.completed ? '✓ ' : '○ '}{l.title}</span>
                  <span style={{ color: colors.textSecondary, fontWeight: 400 }}>{l.minutes} min</span>
                </button>
                {isOpen && (
                  <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                    {l.body.map((p, i) => <p key={i} style={{ margin: 0, color: colors.textSecondary, lineHeight: 1.55 }}>{p}</p>)}
                    {l.quiz ? (
                      <div style={{ padding: 12, borderRadius: 10, backgroundColor: colors.bgElevated }}>
                        <strong>{l.quiz.question}</strong>
                        <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                          {l.quiz.options.map((o, i) => (
                            <button key={i} onClick={() => void answer(l, i)} style={{ padding: '8px 12px', textAlign: 'left', borderRadius: 8, cursor: 'pointer', border: `1px solid ${colors.borderSubtle}`, backgroundColor: 'transparent', color: colors.textPrimary }}>
                              {o}
                            </button>
                          ))}
                        </div>
                        {feedback?.lessonId === l.id && (
                          <div style={{ marginTop: 8, color: feedback.correct ? colors.bullish : colors.bearish }}>
                            {feedback.correct ? 'Correct — lesson completed.' : 'Not quite. Re-read the lesson and try again.'}
                          </div>
                        )}
                      </div>
                    ) : (
                      !l.completed && <button onClick={() => void answer(l)} style={{ justifySelf: 'start', padding: '6px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', cursor: 'pointer' }}>Mark complete</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      ))}
      <div style={{ color: colors.textMuted, fontSize: '0.78rem' }}>Educational content only; not investment advice.</div>
    </div>
  );
}
