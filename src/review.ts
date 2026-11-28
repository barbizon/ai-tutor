import { loadCourse } from './courses.ts';
import { appendReviewed, getProgress, readAttempts, readReviewed } from './enrollment.ts';
import { checkChoice, checkShort, loadSteps } from './steps.ts';
import type { ChoiceStep, ShortStep } from './steps.ts';

// Review mode: the choice and short steps the learner answered wrong come back, checked by the same code as the player.
// No AI, and nothing here touches attempts, grades, gates or the position.
export class ReviewError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

type Reviewable = { itemId: string; itemTitle: string; step: ChoiceStep | ShortStep };

// steps whose latest answer was wrong and that review has not marked learned yet, in course order
function pending(eid: string): Reviewable[] {
  const p = getProgress(eid)!;
  const course = loadCourse(p.courseId);
  const wrong = new Set<string>();
  for (const a of readAttempts(eid)) {
    if (a.type !== 'step') continue;
    const key = `${a.itemId}\n${a.stepId}`;
    if (a.correct) wrong.delete(key); else wrong.add(key);
  }
  for (const r of readReviewed(eid)) wrong.delete(`${r.itemId}\n${r.stepId}`);
  if (!wrong.size) return [];
  return course.items.flatMap((item) => (loadSteps(course, item) ?? []).flatMap((step) =>
    (step.type === 'choice' || step.type === 'short') && wrong.has(`${item.id}\n${step.id}`) ? [{ itemId: item.id, itemTitle: item.title, step }] : []));
}

export const reviewCount = (eid: string): number => pending(eid).length;

// what the learner may see: the question and the options, never the answer
export function reviewItems(eid: string) {
  return pending(eid).map(({ itemId, itemTitle, step }) => ({
    itemId, itemTitle, stepId: step.id, type: step.type, question: step.question,
    ...(step.type === 'choice' ? { options: step.options } : {}),
  }));
}

// right: marked learned and gone from the list; wrong: stays. Returns the verdict and the explanation.
export function answerReview(eid: string, itemId: unknown, stepId: unknown, answer: unknown) {
  const found = pending(eid).find((r) => r.itemId === itemId && r.step.id === stepId);
  if (!found) throw new ReviewError(404, 'This question is not in your review list.');
  if (typeof answer !== 'string' || !answer.trim()) throw new ReviewError(400, 'answer is required');
  const { step } = found;
  if (step.type === 'choice' && !step.options.some((o) => o.key === answer.trim())) throw new ReviewError(400, 'unknown option');
  const correct = step.type === 'choice' ? checkChoice(step, answer) : checkShort(step, answer);
  if (correct) appendReviewed(eid, { itemId: found.itemId, stepId: step.id, answer: answer.trim(), at: new Date().toISOString() });
  return { correct, why: step.why ?? null, ...(step.type === 'choice' ? { answer: step.answer } : {}), left: reviewCount(eid) };
}
