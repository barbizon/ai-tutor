import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.ts';
import { getProgress } from './enrollment.ts';
import type { SpendKind } from './credits.ts';

// Credits used per course and per user, read from usage.jsonl (every charge says which course, run and lesson it was for).
// Lines written before that was recorded have no courseId and are ignored.
type Line = { userId: string; credits: number; courseId: string; enrollmentId?: string; itemId?: string; kind: SpendKind };

const file = () => path.join(dataDir(), 'usage.jsonl');
const round2 = (n: number) => Math.round(n * 100) / 100;

// the parsed lines, kept until the file changes
let cache: { key: string; lines: Line[] } | null = null;
function lines(): Line[] {
  const f = file();
  if (!fs.existsSync(f)) return [];
  const st = fs.statSync(f);
  const key = `${f}:${st.size}:${st.mtimeMs}`;
  if (cache?.key !== key) {
    const all = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Line);
    cache = { key, lines: all.filter((l) => l.courseId && l.credits > 0) };
  }
  return cache.lines;
}

const add = (m: Record<string, number>, k: string, n: number) => { m[k] = round2((m[k] ?? 0) + n); };

export type CourseSpend = {
  total: number;                                    // everything charged for the course, builds included
  build: number;                                    // the part that was building or changing the course
  learners: Record<string, number>;                 // userId -> credits learning (tutor, threads, grading)
  runs: Record<string, number>;                     // run id -> credits
  lessons: Record<string, number>;                  // lesson or exam id -> credits (all learners)
  averages: {
    perLearner: number | null;
    perLesson: number | null;                       // one learner in one lesson
    perFinishedRun: number | null;                  // runs at the completed position
    finishedRuns: number;
  };
};

export function creditsByCourse(courseId: string): CourseSpend {
  const out: CourseSpend = { total: 0, build: 0, learners: {}, runs: {}, lessons: {}, averages: { perLearner: null, perLesson: null, perFinishedRun: null, finishedRuns: 0 } };
  const pairs = new Set<string>();
  let learning = 0;
  for (const l of lines()) {
    if (l.courseId !== courseId) continue;
    out.total = round2(out.total + l.credits);
    if (l.kind === 'build') { out.build = round2(out.build + l.credits); continue; }
    learning += l.credits;
    add(out.learners, l.userId, l.credits);
    if (l.enrollmentId) add(out.runs, l.enrollmentId, l.credits);
    if (l.itemId) { add(out.lessons, l.itemId, l.credits); pairs.add(`${l.enrollmentId}:${l.itemId}`); }
  }
  const finished = Object.entries(out.runs).filter(([eid]) => getProgress(eid)?.position === 'completed').map(([, c]) => c);
  const learners = Object.keys(out.learners).length;
  out.averages = {
    perLearner: learners ? round2(learning / learners) : null,
    perLesson: pairs.size ? round2(learning / pairs.size) : null,
    perFinishedRun: finished.length ? round2(finished.reduce((a, b) => a + b, 0) / finished.length) : null,
    finishedRuns: finished.length,
  };
  return out;
}

// what one user used, course by course (their builds too)
export function creditsByUser(userId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines()) if (l.userId === userId) add(out, l.courseId, l.credits);
  return out;
}

// every course's credits per run, for the courses list (one pass over the log)
export function creditsPerRunByCourse(): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const l of lines()) if (l.enrollmentId && l.kind !== 'build') add(out[l.courseId] ??= {}, l.enrollmentId, l.credits);
  return out;
}
