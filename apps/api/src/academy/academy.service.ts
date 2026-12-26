import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AcademyCourseDto, QuizAnswerResult } from '@atp/types';
import { AcademyProgress, AcademyProgressDocument } from '../database/schemas/academy-progress.schema';
import { COURSES } from './academy-content';

@Injectable()
export class AcademyService {
  constructor(@InjectModel(AcademyProgress.name) private readonly model: Model<AcademyProgressDocument>) {}

  static buildCourses(done: Set<string>): AcademyCourseDto[] {
    return COURSES.map((c) => {
      const lessons = c.lessons.map((l) => ({
        id: l.id,
        title: l.title,
        minutes: l.minutes,
        body: l.body,
        // The answer is never sent to clients before they answer.
        quiz: l.quiz ? { question: l.quiz.question, options: l.quiz.options, answerIndex: -1 } : undefined,
        completed: done.has(l.id),
      }));
      const completedLessons = lessons.filter((l) => l.completed).length;
      return {
        id: c.id,
        title: c.title,
        level: c.level,
        description: c.description,
        lessons,
        completedLessons,
        totalLessons: lessons.length,
        progressPercent: Math.round((completedLessons / lessons.length) * 100),
      };
    });
  }

  private async doneSet(userId: string): Promise<Set<string>> {
    const rows = await this.model.find({ userId: new Types.ObjectId(userId) }).select('lessonId');
    return new Set(rows.map((r) => r.lessonId));
  }

  async courses(userId: string): Promise<AcademyCourseDto[]> {
    return AcademyService.buildCourses(await this.doneSet(userId));
  }

  async course(userId: string, id: string): Promise<AcademyCourseDto> {
    const c = (await this.courses(userId)).find((x) => x.id === id);
    if (!c) throw new NotFoundException({ code: 'COURSE_NOT_FOUND', message: 'Course not found' });
    return c;
  }

  /** Completing a lesson that has a quiz requires the correct answer; wrong answers return correct=false without saving. */
  async answer(userId: string, lessonId: string, answerIndex?: number): Promise<QuizAnswerResult> {
    const seed = COURSES.flatMap((c) => c.lessons.map((l) => ({ courseId: c.id, lesson: l }))).find((x) => x.lesson.id === lessonId);
    if (!seed) throw new NotFoundException({ code: 'LESSON_NOT_FOUND', message: 'Lesson not found' });
    const quiz = seed.lesson.quiz;
    let correct = true;
    if (quiz) {
      if (!Number.isInteger(answerIndex) || answerIndex! < 0 || answerIndex! >= quiz.options.length) {
        throw new BadRequestException({ code: 'ANSWER_REQUIRED', message: 'Select one of the quiz options' });
      }
      correct = answerIndex === quiz.answerIndex;
    }
    if (correct) {
      await this.model.updateOne(
        { userId: new Types.ObjectId(userId), lessonId },
        { $setOnInsert: { userId: new Types.ObjectId(userId), lessonId } },
        { upsert: true },
      );
    }
    return { correct, correctIndex: quiz ? quiz.answerIndex : -1, course: await this.course(userId, seed.courseId) };
  }
}
