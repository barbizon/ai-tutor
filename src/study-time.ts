import fs from 'node:fs';
import path from 'node:path';
import type { Course } from './courses.ts';
import { enrollmentDir, readActivity } from './enrollment.ts';
import { loadSteps } from './steps.ts';

export const KINDS = ['learning', 'checks', 'exercise', 'assessment', 'chat'] as const;
export type Kind = typeof KINDS[number];
export type Kinds = Record<Kind, number>;
// start/end are ISO times (UTC); seconds is the sum of kinds
export type Period = { start: string; end: string; seconds: number; kinds: Kinds };

export const emptyKinds = (): Kinds => ({ learning: 0, checks: 0, exercise: 0, assessment: 0, chat: 0 });

// what the learner was doing in a beat: from the step type; a lesson with no steps (AI-led chat) is chat
export function kindOf(course: Course, itemId: string, stepId: string | null): Kind {
  const item = course.items.find((i) => i.id === itemId);
  const step = stepId && item ? loadSteps(course, item)?.find((s) => s.id === stepId) : undefined;
  if (!step) return 'chat';
  if (step.type === 'explain' || step.type === 'example') return 'learning';
  if (step.type === 'open') return step.kind === 'assessment' ? 'assessment' : 'exercise';
  return 'checks';
}

const sum = (k: Kinds) => Math.round(KINDS.reduce((a, kind) => a + k[kind], 0) * 10) / 10;

export function appendPeriod(eid: string, start: number, end: number, kinds: Kinds): void {
  const seconds = sum(kinds);
  if (seconds <= 0) return;
  const period: Period = { start: new Date(start).toISOString(), end: new Date(end).toISOString(), seconds, kinds };
  fs.appendFileSync(path.join(enrollmentDir(eid), 'sessions.jsonl'), JSON.stringify(period) + '\n');
}

// closed periods plus the one still open, newest first
export function readPeriods(eid: string): Period[] {
  const p = path.join(enrollmentDir(eid), 'sessions.jsonl');
  const periods: Period[] = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const open = readActivity(eid)?.open;
  if (open && sum(open.kinds) > 0) {
    periods.push({ start: new Date(open.start).toISOString(), end: new Date(open.end).toISOString(), seconds: sum(open.kinds), kinds: open.kinds });
  }
  return periods.sort((a, b) => b.start.localeCompare(a.start));
}
