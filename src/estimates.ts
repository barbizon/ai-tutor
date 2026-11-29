import path from 'node:path';
import { dataDir } from './paths.ts';
import { listCourses, loadCourse } from './courses.ts';
import type { Course } from './courses.ts';
import { loadSteps } from './steps.ts';
import { AVERAGES, getSettings } from './settings.ts';
import { creditsFor } from './credits.ts';
import { creditsPerRunByCourse } from './spend.ts';
import { getProgress } from './enrollment.ts';
import { readJson, writeJson } from './users.ts';

// How many credits a course takes one learner, saved when the course is published or uploaded (data/course-estimates.json, never in the
// course folder). 'structure': from its lessons, steps and exams with the average prices. 'measured': from at least MEASURED_RUNS finished
// runs of the course, the average credits they used (worked out on read, not saved).
export type Estimate = { credits: number; basis: 'structure' | 'measured'; at: string; runs?: number };
export const MEASURED_RUNS = 3;

const file = () => path.join(dataDir(), 'course-estimates.json');
const readAll = () => readJson<Record<string, Estimate>>(file(), {});

// chat-mode lesson: tutor replies. Steps lesson: graded open answers plus a few "ask the tutor" replies. Exam: two graded answers.
// choice, short and explain steps cost nothing.
export function structureEstimate(course: Course): number {
  const s = getSettings();
  const reply = creditsFor(s.tutorModel, AVERAGES.tutorReply), graded = creditsFor(s.gradingModel, AVERAGES.gradedAnswer);
  let total = 0;
  for (const item of course.items) {
    if (item.kind === 'exam') { total += graded * 2; continue; }
    const steps = loadSteps(course, item);
    total += steps
      ? steps.filter((x) => x.type === 'open').length * graded + AVERAGES.askRepliesPerLesson * reply
      : AVERAGES.tutorRepliesPerLesson * reply;
  }
  return Math.ceil(total);
}

export function saveEstimate(courseId: string): void {
  writeJson(file(), { ...readAll(), [courseId]: { credits: structureEstimate(loadCourse(courseId)), basis: 'structure', at: new Date().toISOString() } });
}

// startup: every course that has no estimate yet
export function ensureEstimates(): void {
  const known = readAll();
  for (const c of listCourses()) if (!known[c.id]) saveEstimate(c.id);
}

// the saved estimate, or the measured average once enough runs are finished
export function estimateOf(courseId: string, perRun = creditsPerRunByCourse()): Estimate | null {
  const done = Object.entries(perRun[courseId] ?? {}).filter(([eid]) => getProgress(eid)?.position === 'completed').map(([, c]) => c);
  if (done.length >= MEASURED_RUNS) return { credits: Math.round(done.reduce((a, b) => a + b, 0) / done.length), basis: 'measured', at: new Date().toISOString(), runs: done.length };
  return readAll()[courseId] ?? null;
}

// the fields every course JSON carries
export function estimateFields(courseId: string, perRun?: ReturnType<typeof creditsPerRunByCourse>) {
  const e = estimateOf(courseId, perRun);
  return { estimatedCredits: e?.credits ?? null, estimateBasis: e?.basis ?? null };
}

export function dropEstimate(courseId: string): void {
  const { [courseId]: _, ...rest } = readAll();
  writeJson(file(), rest);
}
