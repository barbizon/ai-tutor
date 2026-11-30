import { bestScores } from './certificate.ts';
import type { AttemptRecord } from './enrollment.ts';
import { stepLabel } from './steps.ts';
import type { Step } from './steps.ts';

// What a Week review says from the data alone (no AI): where the lesson lost points and which checks were missed.
export type WeakItem = { stepId: string; task: string; name: string; earned: number; max: number; reasons: string[] };
export type WrongCheck = { stepId: string; title: string; question: string };
export type Checks = { total: number; right: number; wrong: WrongCheck[] };

// rubric items that lost points, on the best grade of each task of the lesson
function weakItems(attempts: AttemptRecord[], itemId: string, steps: Step[]): WeakItem[] {
  return bestScores(attempts, itemId).flatMap((s) => {
    const step = steps.find((x) => x.id === s.stepId);
    return s.result.items.filter((i) => i.earned < i.max).map((i) => ({
      stepId: s.stepId ?? '', task: step ? stepLabel(step) : s.assessmentId, name: i.name, earned: i.earned, max: i.max,
      reasons: i.deductions.map((d) => `${d.reason} (−${d.points})`),
    }));
  });
}

// the choice and short steps of the lesson judged by the first answer; a later right answer does not hide a first miss
function checksOf(attempts: AttemptRecord[], itemId: string, steps: Step[]): Checks {
  const first = new Map<string, boolean>();
  for (const a of attempts) if (a.type === 'step' && a.itemId === itemId && !first.has(a.stepId)) first.set(a.stepId, a.correct);
  const answered = steps.filter((s) => (s.type === 'choice' || s.type === 'short') && first.has(s.id));
  const wrong = answered.flatMap((s) => !first.get(s.id) && 'question' in s ? [{ stepId: s.id, title: stepLabel(s), question: s.question }] : []);
  return { total: answered.length, right: answered.length - wrong.length, wrong };
}

export function weekFacts(attempts: AttemptRecord[], itemId: string, steps: Step[]) {
  return { weak: weakItems(attempts, itemId, steps), checks: checksOf(attempts, itemId, steps) };
}
