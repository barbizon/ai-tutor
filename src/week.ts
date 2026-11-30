import { listThreads, readDrills, readRecaps, readWeekReviews, saveWeekReview } from './enrollment.ts';
import type { Drill, WeekReview } from './enrollment.ts';
import { needCredits } from './credits.ts';
import { validateRubric } from './grading.ts';
import { bestGrade, ctxFor, lessonLeft, openGrades, PlayerError, runThread } from './player.ts';
import type { Ctx, Run } from './player.ts';
import { reviewCount } from './review.ts';
import { isBusy } from './session.ts';
import { stepLabel } from './steps.ts';
import { createThread, threadMessages } from './threads.ts';
import { weekFacts } from './week-facts.ts';

// Week review of a finished lesson. Everything here is practice and information: nothing writes attempts.jsonl or moves the position.

const RETRY = 'Your last reply was not the JSON object described in the rules. Reply again with only that JSON object.';
const WRITE_FAILED = 'Could not write the review — try again';

// only a lesson with steps that the position has moved past has a review
function weekCtx(eid: string, itemId: unknown): Ctx {
  const c = typeof itemId === 'string' ? ctxFor(eid, itemId) : null;
  if (!c || !lessonLeft(c)) throw new PlayerError(404, 'week review not available');
  return c;
}

// does the lesson's record page offer the review?
export function weekAvailable(eid: string, itemId: string): boolean {
  const c = ctxFor(eid, itemId);
  return !!c && lessonLeft(c);
}

// a drill with the grades it got and its latest conversation (for follow-up questions)
function drillView(eid: string, d: Drill) {
  const grades = readDrills(eid).filter((g) => g.drillId === d.id);
  const t = listThreads(eid).findLast((x) => x.mode === 'drill' && x.drillId === d.id);
  return { ...d, tries: grades.map((g) => g.total), best: grades.length ? Math.max(...grades.map((g) => g.total)) : null, latest: grades.at(-1) ?? null,
    thread: t ? { id: t.id, messages: threadMessages(eid, t.id).map((m) => ({ role: m.role, text: m.text, at: m.at })) } : null };
}

export function weekView(eid: string, itemId: unknown) {
  const c = weekCtx(eid, itemId);
  const { weak, checks } = weekFacts(c.attempts, c.item.id, c.steps);
  const review = readWeekReviews(eid)[c.item.id];
  const after = c.course.items[c.course.items.findIndex((i) => i.id === c.item.id) + 1];
  return {
    item: { id: c.item.id, title: c.item.title }, passMark: c.p.passMark, position: c.p.position,
    // the lesson that follows, when that is where the learner is: the page then offers to continue to it
    nextTitle: after && after.id === c.p.position ? after.title : null,
    finishedAt: readRecaps(eid).find((r) => r.itemId === c.item.id)?.at ?? null,
    tasks: c.steps.flatMap((step) => {
      if (step.type !== 'open') return [];
      const best = bestGrade(openGrades(c, step));
      return [{ stepId: step.id, title: stepLabel(step), kind: step.kind, tries: best?.tries ?? [], best: best?.total ?? null,
        passed: !!best?.passed, skipped: !best, canRaise: !best?.passed }];
    }),
    checks: { ...checks, reviewCount: reviewCount(eid) },
    weak,
    ai: review ? { at: review.at, summary: review.summary, recommendations: review.recommendations.map((r) => ({
      ...r, stepTitle: stepLabel(c.steps.find((s) => s.id === r.stepId)!),
    })), drills: review.drills.map((d) => drillView(eid, d)) } : null,
  };
}

// the AI's reply as a review, or null when it is not what the rules ask for
function parseReview(text: string, c: Ctx, hasWeak: boolean, firstDrill: number): WeekReview | null {
  let j: any;
  try { j = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return null; }
  const str = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  if (!str(j?.summary)) return null;
  const review: WeekReview = { at: new Date().toISOString(), summary: j.summary.trim(), recommendations: [], drills: [] };
  if (!hasWeak) return review;          // nothing weak: there is nothing to recommend or drill
  const { recommendations: recs, drills } = j;
  if (!Array.isArray(recs) || recs.length < 2 || recs.length > 4 || !Array.isArray(drills) || drills.length < 2 || drills.length > 3) return null;
  if (!recs.every((r) => str(r?.weak) && str(r?.todo) && c.steps.some((s) => s.id === r.stepId))) return null;
  const rubricOk = (r: unknown) => Array.isArray(r) && r.length >= 2 && r.length <= 3
    && r.every((i) => str(i?.name) && typeof i.max === 'number') && validateRubric(r) === null;
  if (!drills.every((d) => str(d?.weak) && str(d?.task) && rubricOk(d.rubric))) return null;
  review.recommendations = recs.map((r) => ({ weak: r.weak.trim(), todo: r.todo.trim(), stepId: r.stepId }));
  review.drills = drills.map((d, i) => ({ id: `d${firstDrill + i}`, weak: d.weak.trim(), task: d.task.trim(),
    rubric: d.rubric.map((r: { name: string; max: number }) => ({ name: r.name, max: r.max })) }));
  return review;
}

// Writes the review (the first time, or "New drills"): one AI call, a second one when the first reply is not valid JSON.
// The raw reply never reaches the page; a failure is one message and the page offers a retry.
export function writeWeek(eid: string, itemId: unknown): { run: Run } {
  const c = weekCtx(eid, itemId);
  needCredits(c.p.userId);
  if (isBusy(eid)) throw new PlayerError(409, 'busy');
  return { run: async () => {
    const old = readWeekReviews(eid)[c.item.id];
    const earlier = [...(old?.previous ?? []), ...(old?.drills ?? [])];
    const facts = weekFacts(c.attempts, c.item.id, c.steps);
    const hasWeak = facts.weak.length + facts.checks.wrong.length > 0;
    for (const hint of [null, RETRY]) {
      const t = createThread(eid, { itemId: c.item.id, mode: 'week' });
      await runThread(eid, t, hint, null, false)(() => {});
      const last = threadMessages(eid, t.id).at(-1);
      if (last?.role !== 'tutor') break;         // the engine failed: asking again would fail the same way
      const review = parseReview(last.text, c, hasWeak, earlier.length + 1);
      if (review) {
        saveWeekReview(eid, c.item.id, { ...review, ...(earlier.length ? { previous: earlier } : {}) });
        return;
      }
    }
    throw new Error(WRITE_FAILED);
  } };
}

// a drill answer: graded in its own thread (practice only), like an open step but without touching the lesson's grades
export function drillAnswer(eid: string, itemId: unknown, drillId: unknown, text: unknown): { run: Run } {
  const c = weekCtx(eid, itemId);
  if (!readWeekReviews(eid)[c.item.id]?.drills.some((d) => d.id === drillId)) throw new PlayerError(404, 'drill not found');
  if (typeof text !== 'string' || !text.trim()) throw new PlayerError(400, 'answer is required');
  needCredits(c.p.userId);
  if (isBusy(eid)) throw new PlayerError(409, 'busy');
  const t = createThread(eid, { itemId: c.item.id, mode: 'drill', drillId: drillId as string });
  return { run: runThread(eid, t, text, null, false) };
}
