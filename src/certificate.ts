import { loadCourse } from './courses.ts';
import { getProgress, readAttempts, readRecaps } from './enrollment.ts';
import type { AttemptRecord } from './enrollment.ts';
import { loadSteps } from './steps.ts';
import { effectiveScores } from './tools.ts';
import { getUser } from './users.ts';

export class CertificateError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

type Point = { text: string; pct: number };
const MAX_POINTS = 5;
const STRONG_FROM = 70;      // a point under 70% is never listed as strong

// the best grade of each task (corrections applied; the latest of equal ones), optionally of one lesson only
export function bestScores(attempts: AttemptRecord[], itemId?: string): ReturnType<typeof effectiveScores> {
  const latest = new Map<string, ReturnType<typeof effectiveScores>[number]>();
  for (const s of effectiveScores(attempts)) {
    if (itemId !== undefined && s.gateId !== itemId) continue;
    const k = s.stepId ? `${s.gateId}/${s.stepId}` : s.assessmentId;
    if (s.result.total >= (latest.get(k)?.result.total ?? -1)) latest.set(k, s);
  }
  return [...latest.values()];
}

// rubric items by name across the best grade of each task: points earned over points possible.
// A task answered again counts with its best grade, so raising a grade raises these points.
function rubricPoints(attempts: AttemptRecord[]): Point[] {
  const totals = new Map<string, { earned: number; max: number }>();
  for (const s of bestScores(attempts)) {
    for (const i of s.result.items) {
      const t = totals.get(i.name) ?? { earned: 0, max: 0 };
      totals.set(i.name, { earned: t.earned + i.earned, max: t.max + i.max });
    }
  }
  return [...totals].filter(([, t]) => t.max > 0).map(([name, t]) => {
    const pct = Math.round((t.earned / t.max) * 100);
    return { text: `${name} — ${pct}% of points`, pct };
  });
}

// per lesson: the choice and short steps answered right at the first try
function quickCheckPoints(eid: string, attempts: AttemptRecord[]): Point[] {
  const course = loadCourse(getProgress(eid)!.courseId);
  const first = new Map<string, boolean>();         // "item/step" -> the first answer was right
  for (const a of attempts) if (a.type === 'step' && !first.has(`${a.itemId}/${a.stepId}`)) first.set(`${a.itemId}/${a.stepId}`, a.correct);
  return course.items.flatMap((item) => {
    const ids = (loadSteps(course, item) ?? []).filter((s) => s.type === 'choice' || s.type === 'short').map((s) => `${item.id}/${s.id}`)
      .filter((k) => first.has(k));
    if (!ids.length) return [];
    const right = ids.filter((k) => first.get(k)).length;
    return [{ text: `${item.title.replace(': ', ' · ')} quick checks — ${right} of ${ids.length} right first time`, pct: Math.round((right / ids.length) * 100) }];
  });
}

// the best points on one side and the weakest on the other; a point is never on both sides
export function splitPoints(points: Point[]): { strengths: Point[]; weaknesses: Point[] } {
  const sorted = [...points].sort((a, b) => b.pct - a.pct);
  const strongN = Math.min(MAX_POINTS, Math.ceil(sorted.length / 2));
  const weakN = Math.min(MAX_POINTS, sorted.length - strongN);
  return {
    strengths: sorted.slice(0, strongN).filter((p) => p.pct >= STRONG_FROM),
    weaknesses: sorted.slice(sorted.length - weakN).filter((p) => p.pct < 100).reverse(),
  };
}

export function certificateJson(eid: string) {
  const p = getProgress(eid)!;
  if (p.position !== 'completed') throw new CertificateError(409, 'not-completed');
  const course = loadCourse(p.courseId);
  const attempts = readAttempts(eid);
  // the final score of each gate: its best graded assessment
  const finals = new Map<string, number>();
  for (const s of effectiveScores(attempts)) if (s.kind === 'assessment') finals.set(s.gateId, Math.max(finals.get(s.gateId) ?? 0, s.result.total));
  const scores = [...finals.values()];
  return {
    learner: getUser(p.userId)?.name ?? '',
    course: { id: course.id, title: course.title, icon: course.icon, color: course.color },
    completedAt: readRecaps(eid).map((r) => r.at).sort().at(-1) ?? p.lastActivityAt,
    passMark: p.passMark,
    averageScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    gradedCount: scores.length,
    ...splitPoints([...rubricPoints(attempts), ...quickCheckPoints(eid, attempts)]),
  };
}
