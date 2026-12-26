import { AcademyService } from './academy.service';
import { COURSES } from './academy-content';

const UID = 'bbbbbbbbbbbbbbbbbbbbbbbb';
function build(done: string[] = []) {
  const model = {
    find: jest.fn().mockReturnValue({ select: jest.fn().mockResolvedValue(done.map((lessonId) => ({ lessonId }))) }),
    updateOne: jest.fn().mockResolvedValue({}),
  };
  return { svc: new AcademyService(model as never), model };
}

describe('AcademyService', () => {
  it('content is well-formed: unique ids, quiz answers in range', () => {
    const ids = COURSES.flatMap((c) => c.lessons.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of COURSES.flatMap((c) => c.lessons)) {
      if (l.quiz) expect(l.quiz.answerIndex).toBeLessThan(l.quiz.options.length);
    }
  });

  it('computes progress and never leaks quiz answers', () => {
    const courses = AcademyService.buildCourses(new Set(['sb-1', 'sb-2']));
    const basics = courses.find((c) => c.id === 'stock-basics')!;
    expect(basics.completedLessons).toBe(2);
    expect(basics.progressPercent).toBe(67);
    expect(courses.flatMap((c) => c.lessons).every((l) => !l.quiz || l.quiz.answerIndex === -1)).toBe(true);
  });

  it('correct answer saves progress; wrong answer does not; missing answer is rejected', async () => {
    const { svc, model } = build();
    const ok = await svc.answer(UID, 'sb-1', 1);
    expect(ok.correct).toBe(true);
    expect(model.updateOne).toHaveBeenCalledTimes(1);
    const bad = await svc.answer(UID, 'sb-1', 0);
    expect(bad.correct).toBe(false);
    expect(model.updateOne).toHaveBeenCalledTimes(1);
    await expect(svc.answer(UID, 'sb-1')).rejects.toThrow();
    await expect(svc.answer(UID, 'nope', 0)).rejects.toThrow();
  });
});
