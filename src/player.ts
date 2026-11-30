import { loadCourse } from './courses.ts';
import type { Course, Item } from './courses.ts';
import {
  appendAttempt, appendCorrection, appendNote, appendRecap, getProgress, getThread, knownTerms, listThreads, readAttempts, readMessages as readMessagesOf, readParked, saveProgress,
} from './enrollment.ts';
import type { AttemptRecord, Progress, Thread, ThreadMode } from './enrollment.ts';
import { stripChoices } from './dashboard.ts';
import { isPass } from './grading.ts';
import { checkChoice, checkShort, loadSteps, stepLabel } from './steps.ts';
import type { ChoiceStep, OpenStep, ShortStep, Step } from './steps.ts';
import { createThread, runThreadTurn, threadMessages, threadOpen } from './threads.ts';
import { isBusy } from './session.ts';
import { needCredits } from './credits.ts';
import { advance, effectiveScores, gateStatus, publishRubric } from './tools.ts';

export class PlayerError extends Error {
  status: number;
  constructor(status: number, code: string) { super(code); this.status = status; }
}

export type Ctx = { p: Progress; course: Course; item: Item; steps: Step[]; attempts: AttemptRecord[] };
type Rubric = Extract<AttemptRecord, { type: 'rubric' }>;
export type Variant = { id: string; scenario: string; generated?: boolean };
export type PlayerEvent = unknown;

// null = chat mode: the position has no steps file (or the course is completed)
export function playerCtx(eid: string): Ctx | null {
  const p = getProgress(eid);
  return p ? ctxFor(eid, p.position) : null;
}

// the same context for any lesson of the run (a task answered again from the course page)
export function ctxFor(eid: string, itemId: string): Ctx | null {
  const p = getProgress(eid);
  if (!p) return null;
  const course = loadCourse(p.courseId);
  const item = course.items.find((i) => i.id === itemId);
  const steps = item && loadSteps(course, item);
  return item && steps?.length ? { p, course, item, steps, attempts: readAttempts(eid) } : null;
}

function needCtx(eid: string): Ctx {
  const c = playerCtx(eid);
  if (!c) throw new PlayerError(409, 'chat-mode');
  return c;
}

export const isKnownExplain = (s: Step, known: string[]) => s.type === 'explain' && !!s.term
  && known.some((k) => k === s.term!.toLowerCase() || k === s.term!.replace(/\s*\(.*\)\s*$/, '').toLowerCase());

// the index of the first step from `from` on that is not an explain step of a known term (the last step is never skipped)
function settle(eid: string, c: Ctx, from: number): number {
  const known = knownTerms(eid);
  let i = from;
  while (i < c.steps.length - 1 && isKnownExplain(c.steps[i], known)) i++;
  return i;
}

function setIndex(eid: string, i: number): void {
  const p = getProgress(eid)!;
  saveProgress({ ...p, stepIndex: i });
}

function currentIndex(eid: string, c: Ctx): number {
  const stored = Math.min(c.p.stepIndex ?? 0, c.steps.length - 1);
  const i = settle(eid, c, stored);
  if (i !== (c.p.stepIndex ?? 0)) setIndex(eid, i);
  return i;
}

const lastStepRecord = (c: Ctx, step: Step) =>
  c.attempts.findLast((a) => a.type === 'step' && a.itemId === c.item.id && a.stepId === step.id) as Extract<AttemptRecord, { type: 'step' }> | undefined;

const stepRubrics = (c: Ctx, step: Step) =>
  c.attempts.filter((a): a is Rubric => a.type === 'rubric' && a.gateId === c.item.id && a.stepId === step.id);

// every graded attempt of an open step, oldest first, judged at the current pass mark
export function openGrades(c: Ctx, step: Step) {
  const ids = new Set(stepRubrics(c, step).map((r) => r.assessmentId));
  return effectiveScores(c.attempts).filter((s) => ids.has(s.assessmentId))
    .map((s) => ({ assessmentId: s.assessmentId, total: s.result.total, critical: s.result.critical, passed: isPass(s.result, c.p.passMark) }));
}

// the grade that counts for a task: its best (the latest of equal ones), with every total on the way
export function bestGrade(grades: ReturnType<typeof openGrades>) {
  if (!grades.length) return undefined;
  const best = grades.reduce((b, g) => (g.total >= b.total && !(b.passed && !g.passed) ? g : b));
  return { ...best, tries: grades.map((g) => g.total) };
}

// the answer a grade was given for: the learner's first message in that grade thread
function gradedAnswer(eid: string, assessmentId: string): string | null {
  const t = listThreads(eid).find((x) => x.mode === 'grade' && x.assessmentId === assessmentId);
  return (t && threadMessages(eid, t.id).find((m) => m.role === 'learner')?.text) ?? null;
}

// the newest long text the learner wrote in this task's grade chats (a revised version that was never graded)
function latestVersion(c: Ctx, step: Step): string | null {
  const ids = new Set(stepRubrics(c, step).map((r) => r.assessmentId));
  const tids = new Set(listThreads(c.p.id).filter((t) => t.mode === 'grade' && ids.has(t.assessmentId!)).map((t) => t.id));
  const graded = new Set([...ids].map((id) => gradedAnswer(c.p.id, id)));
  const m = readMessagesOf(c.p.id).findLast((x) => x.role === 'learner' && tids.has(x.threadId!) && x.text.length >= 300);
  return m && !graded.has(m.text) ? m.text : null;
}

function stepResult(c: Ctx, step: Step) {
  if (step.type === 'choice' || step.type === 'short') {
    const r = lastStepRecord(c, step);
    return r && { correct: r.correct, answer: r.answer };
  }
  if (step.type === 'open') {
    const best = bestGrade(openGrades(c, step));
    return best && { ...best, answer: gradedAnswer(c.p.id, best.assessmentId), latest: latestVersion(c, step) };
  }
  return undefined;
}

// can the learner move on from this step? A gated open step needs a pass at the current pass mark.
function complete(c: Ctx, step: Step): boolean {
  if (step.type === 'choice' || step.type === 'short') return !!lastStepRecord(c, step);
  if (step.type === 'open') {
    const grades = openGrades(c, step);
    return step.gate ? grades.some((g) => g.passed) : grades.length > 0;   // practice: any grade; it can be raised later
  }
  return true;
}

// what the learner may see of a step: tutor-only fields are removed, answers and explanations only after answering
function publicStep(c: Ctx, step: Step) {
  if (step.type === 'explain' || step.type === 'example') return step;
  const answered = step.type !== 'open' && !!lastStepRecord(c, step);
  const { id, title, type } = step;
  if (step.type === 'choice') {
    return { id, title, type, question: step.question, options: step.options, reason: step.reason === true,
      ...(answered ? { answer: step.answer, why: step.why } : {}) };
  }
  if (step.type === 'short') return { id, title, type, question: step.question, ...(answered ? { why: step.why } : {}) };
  return { id, title, type, kind: step.kind, gate: step.gate === true, task: step.task,
    rubric: step.rubric.map((r) => ({ name: r.name, max: r.max })) };
}

// the scenario the AI wrote for a variant thread: its last finished tutor message
function generatedScenario(eid: string, t: Thread): string | null {
  const m = threadMessages(eid, t.id).findLast((x) => x.role === 'tutor' && !x.text.endsWith('…(stopped)'));
  return m ? stripChoices(m.text).trim() : null;
}

// the scenario of the learner's next attempt at an open step: the written variants, then AI-written ones; only a graded
// attempt uses a scenario up
function variantFor(eid: string, c: Ctx, step: OpenStep): { variant: Variant | null; needsVariant: boolean } {
  const written = step.variants ?? [];
  if (!written.length) return { variant: null, needsVariant: false };
  const rubrics = stepRubrics(c, step);
  const n = rubrics.length;
  // practice is fixed, not re-sat: a new answer keeps the scenario it was graded on
  if (!step.gate && n) return { variant: { id: 'same', scenario: rubrics.at(-1)!.scenario }, needsVariant: false };
  const graded = new Set(c.attempts.flatMap((a) => a.type === 'grade' ? [a.assessmentId] : []));
  // the last attempt was never graded (e.g. an answer written for another scenario): answer the same scenario again
  const last = rubrics.at(-1);
  if (last && !graded.has(last.assessmentId)) return { variant: { id: 'retry', scenario: last.scenario }, needsVariant: false };
  const used = new Set(rubrics.filter((r) => graded.has(r.assessmentId)).map((r) => r.scenario));
  const generated = listThreads(eid).filter((t) => t.mode === 'variant' && t.itemId === c.item.id && t.stepId === step.id)
    .flatMap((t) => generatedScenario(eid, t) ?? []);
  const fresh = written.find((v) => !used.has(v.scenario));
  if (fresh) return { variant: fresh, needsVariant: false };
  const i = generated.findIndex((g) => !used.has(g));
  return i >= 0 ? { variant: { id: `generated-${i + 1}`, scenario: generated[i], generated: true }, needsVariant: false }
    : { variant: null, needsVariant: true };
}

// the buttons the learner sees on a step right now, as the page draws them (actions() in public/player-view.js, the task
// page): the tutor may name only these. In a grade thread the answer is being graded, so the next one is "a new answer".
export function stepButtons(eid: string, itemId: string, stepId: string, mode: ThreadMode): string[] {
  const c = ctxFor(eid, itemId);
  const step = c?.steps.find((s) => s.id === stepId);
  if (!c || !step) return [];
  const index = currentIndex(eid, c);
  if (c.item.id !== c.p.position || c.steps[index].id !== stepId) {
    return step.type === 'open'
      ? ['"Send for a new grade" on this task page (reached by "Try again" next to the task in the finished steps or in Grades on My courses)']
      : ['none on this step: it is finished and the learner is further on'];
  }
  const out: string[] = [];
  const canNext = complete(c, step);
  if (canNext) out.push(index === c.steps.length - 1 ? 'Finish lesson' : 'Next');
  if (step.type === 'choice' || step.type === 'short') {
    const last = lastStepRecord(c, step);
    if (!last) out.push(step.type === 'choice' ? 'the answer options on the step (checked at once)' : 'the answer box with "Check" on the step (checked at once)');
    else if (!last.correct) out.push('Try again (answer this check again on the step)');
  }
  if (step.type === 'open') {
    const graded = mode === 'grade' || openGrades(c, step).length > 0;
    out.push(variantFor(eid, c, step).needsVariant ? 'Get a new scenario' : graded ? 'Write a new answer' : 'Write answer');
    if (step.gate && !canNext) out.push('Skip for now');
  }
  if (step.type === 'explain' && step.term) out.push('I know this');
  const explained = listThreads(eid).some((t) => t.itemId === c.item.id && t.stepId === step.id && t.mode === 'explain');
  if ((step.type === 'explain' || step.type === 'example') && !explained) out.push('Explain differently');
  out.push('Ask the tutor');
  return out;
}

export function playerState(eid: string) {
  const c = playerCtx(eid);
  if (!c) {
    const p = getProgress(eid)!;
    const item = loadCourse(p.courseId).items.find((i) => i.id === p.position);
    return { mode: 'chat' as const, item: item ? { id: item.id, title: item.title, kind: item.kind, gated: item.gated } : null };
  }
  const index = currentIndex(eid, c);
  const step = c.steps[index];
  const canNext = complete(c, step);
  return {
    mode: 'steps' as const,
    item: { id: c.item.id, title: c.item.title, kind: c.item.kind, gated: c.item.gated },
    steps: c.steps.map((s, i) => ({ id: s.id, type: s.type, title: s.title, done: i < index || (i === index && canNext && s.type !== 'explain' && s.type !== 'example'), result: stepResult(c, s),
      // what a finished step said: the question, options and explanation (answers only after answering, as on the step)
      ...(i < index ? { view: publicStep(c, s) } : {}) })),
    index,
    current: publicStep(c, step),
    canNext,
    ...(step.type === 'open' ? variantFor(eid, c, step) : {}),
    threads: listThreads(eid).filter((t) => t.itemId === c.item.id && t.mode !== 'week' && t.mode !== 'drill').map((t) => ({
      id: t.id, stepId: t.stepId, mode: t.mode, open: threadOpen(t),
      messages: threadMessages(eid, t.id).map((m) => ({ role: m.role, text: m.text, at: m.at })),
    })),
    later: readParked(eid).map((q) => ({ text: q.text, at: q.at, itemId: q.itemId })),
    gate: c.item.gated ? gateStatus(c.course, c.p, c.attempts)[c.item.id] : null,
  };
}

// The lesson is over: write the recap from data and move the position on. Returns where the learner went.
function finishLesson(eid: string, c: Ctx): { from: string; to: string } {
  const checks = c.attempts.filter((a): a is Extract<AttemptRecord, { type: 'step' }> => a.type === 'step' && a.itemId === c.item.id);
  const latestChecks = new Map(checks.map((a) => [a.stepId, a.correct]));
  const grades = effectiveScores(c.attempts).filter((s) => s.gateId === c.item.id);
  const weak = [...new Set(grades.at(-1)?.result.items.filter((i) => i.earned < i.max).map((i) => i.name) ?? [])];
  const known = knownTerms(eid);
  const recap = [
    `Finished the written steps.`,
    latestChecks.size ? `Checks: ${[...latestChecks.values()].filter(Boolean).length}/${latestChecks.size} correct.` : '',
    grades.length ? `Scores: ${grades.map((g) => g.result.total).join(', ')}.` : '',
    weak.length ? `Weak: ${weak.join(', ')}.` : '',
    known.length ? `Known terms: ${known.join(', ')}.` : '',
  ].filter(Boolean).join(' ');
  const next = c.course.items[c.course.items.findIndex((i) => i.id === c.item.id) + 1];
  const to = next?.id ?? 'completed';
  const r = advance(eid, { to, recap });
  if (!r.ok) throw new PlayerError(409, r.text);
  return { from: c.item.id, to };
}

// on the last step, complete, with the gate passed at the current pass mark: the lesson is done
function maybeFinish(eid: string): { from: string; to: string } | null {
  const c = playerCtx(eid);
  if (!c) return null;
  const index = currentIndex(eid, c);
  const gateOpen = c.item.gated && gateStatus(c.course, c.p, c.attempts)[c.item.id] !== 'passed';
  return index === c.steps.length - 1 && complete(c, c.steps[index]) && !gateOpen ? finishLesson(eid, c) : null;
}

export function next(eid: string) {
  const c = needCtx(eid);
  const index = currentIndex(eid, c);
  if (!complete(c, c.steps[index])) throw new PlayerError(409, 'step-not-done');
  if (index < c.steps.length - 1) {
    setIndex(eid, settle(eid, c, index + 1));
    return playerState(eid);
  }
  if (!maybeFinish(eid)) throw new PlayerError(409, 'gate-open');
  return { ...playerState(eid), advancedFrom: c.item.id };
}

// a gated assessment the learner does not want to do now: move on, the gate stays open and can be passed later from its task page
export function skipGate(eid: string) {
  const c = needCtx(eid);
  const index = currentIndex(eid, c);
  const step = c.steps[index];
  if (step.type !== 'open' || !step.gate || complete(c, step)) throw new PlayerError(409, 'nothing-to-skip');
  if (isBusy(eid)) throw new PlayerError(409, 'busy');
  if (index < c.steps.length - 1) {
    setIndex(eid, settle(eid, c, index + 1));
    return playerState(eid);
  }
  const next = c.course.items[c.course.items.findIndex((i) => i.id === c.item.id) + 1];
  const p = getProgress(eid)!;
  p.position = next?.id ?? 'completed';
  delete p.stepIndex;
  saveProgress(p);
  appendRecap(eid, { itemId: c.item.id, text: `Skipped the assessment "${stepLabel(step)}" for now; the gate is still open.`, at: new Date().toISOString() });
  return { ...playerState(eid), advancedFrom: c.item.id };
}

export function known(eid: string, term: unknown) {
  const c = needCtx(eid);
  if (typeof term !== 'string' || !term.trim()) throw new PlayerError(400, 'term is required');
  appendNote(eid, `knows: ${term.trim()}`);
  currentIndex(eid, c);      // skips the current explain step if it teaches this term
  return playerState(eid);
}

export type Run = (onEvent: (e: PlayerEvent) => void) => Promise<void>;

// runs one thread turn, then lets the lesson finish when that turn completed it
export function runThread(eid: string, t: Thread, text: string | null, variant: string | null, finish = true): Run {
  return async (onEvent) => {
    onEvent({ type: 'thread', id: t.id, mode: t.mode, stepId: t.stepId });
    await runThreadTurn(eid, t.id, text, variant, onEvent);
    if (t.mode === 'variant') {
      const scenario = generatedScenario(eid, t);
      const c = playerCtx(eid);
      if (scenario && c) {
        const step = c.steps.find((s) => s.id === t.stepId)!;
        appendCorrection(eid, {
          itemId: c.item.id, enrollmentId: eid, courseId: c.course.id, at: new Date().toISOString(), stepId: step.id, concept: stepLabel(step),
          learnerSaid: `used all ${(step as OpenStep).variants?.length ?? 0} written scenarios`,
          correction: 'the AI wrote a new scenario for the next attempt', cause: 'generated-variant',
        });
      }
    }
    const done = finish && maybeFinish(eid);
    if (done) onEvent({ type: 'advanced', ...done });
  };
}

const currentOpenVariant = (eid: string, c: Ctx, step: Step) => step.type === 'open' ? variantFor(eid, c, step).variant?.scenario ?? null : null;

// choice/short: checked at once. open: rubric published, grade thread created; `run` streams it.
export function answer(eid: string, text: unknown):
  { checked: { correct: boolean; why?: string } } | { run: Run } {
  const c = needCtx(eid);
  const step = c.steps[currentIndex(eid, c)];
  if (typeof text !== 'string' || !text.trim()) throw new PlayerError(400, 'answer is required');
  if (step.type === 'explain' || step.type === 'example') throw new PlayerError(409, 'nothing-to-answer');
  if (step.type === 'choice' || step.type === 'short') {
    // a wrong check can be tried again on the step (Try again); a right one is done
    if (lastStepRecord(c, step)?.correct) throw new PlayerError(409, 'already-answered');
    const choice = step as ChoiceStep;
    if (step.type === 'choice' && !choice.options.some((o) => o.key === text.trim())) throw new PlayerError(400, 'unknown option');
    const correct = step.type === 'choice' ? checkChoice(choice, text) : checkShort(step as ShortStep, text);
    appendAttempt(eid, { type: 'step', itemId: c.item.id, stepId: step.id, answer: text.trim(), correct, at: new Date().toISOString() });
    return { checked: { correct, why: step.why } };
  }
  // the current open step can always be answered again, passed or not; the best grade counts
  needCredits(c.p.userId);
  if (isBusy(eid)) throw new PlayerError(409, 'busy');
  const { variant, needsVariant } = variantFor(eid, c, step);
  if (needsVariant) throw new PlayerError(409, 'variant-needed');
  const scenario = variant?.scenario ?? stepLabel(step);
  const pub = publishRubric(eid, {
    gateId: c.item.id, stepId: step.id, kind: step.kind, scenario, items: step.rubric.map((r) => ({ name: r.name, max: r.max })),
  });
  if (!pub.ok) throw new PlayerError(409, pub.text);
  const assessmentId = pub.text.match(/Rubric published as (\S+)\./)![1];
  const t = createThread(eid, { itemId: c.item.id, stepId: step.id, mode: 'grade', assessmentId });
  return { run: runThread(eid, t, text, scenario) };
}

/* ---- raising a grade later: any graded task that has not passed, in any lesson reached, without moving the position ---- */

// every graded open task of the run, lesson by lesson: tries on the way, the best grade, and whether it can be raised
type TaskGrade = { itemId: string; itemTitle: string; stepId: string; title: string; kind: 'practice' | 'assessment';
  tries: number[]; best: number | null; passed: boolean; canRaise: boolean;
  weekReview: boolean };     // the lesson is behind the learner: its Week review is open

export function taskGrades(eid: string): TaskGrade[] {
  const p = getProgress(eid);
  if (!p) return [];
  const course = loadCourse(p.courseId);
  return course.items.flatMap((item) => {
    const c = ctxFor(eid, item.id);
    if (!c) return [];
    const left = lessonLeft(c);
    return c.steps.flatMap((step): TaskGrade[] => {
      const best = step.type === 'open' ? bestGrade(openGrades(c, step)) : undefined;
      if (!best && step.type === 'open' && step.gate && left) {
        return [{ itemId: item.id, itemTitle: item.title, stepId: step.id, title: stepLabel(step), kind: step.kind,
          tries: [], best: null, passed: false, canRaise: true, weekReview: left }];
      }
      if (!best) return [];
      return [{ itemId: item.id, itemTitle: item.title, stepId: step.id, title: stepLabel(step), kind: (step as OpenStep).kind,
        tries: best.tries, best: best.total, passed: best.passed, canRaise: !best.passed, weekReview: left }];
    });
  });
}

// a lesson the position has moved past (a skipped gate stays answerable from there)
export function lessonLeft(c: Ctx): boolean {
  const ids = c.course.items.map((i) => i.id);
  return c.p.position === 'completed' || ids.indexOf(c.item.id) < ids.indexOf(c.p.position);
}

function raiseCtx(eid: string, itemId: unknown, stepId: unknown): { c: Ctx; step: OpenStep } {
  const c = typeof itemId === 'string' ? ctxFor(eid, itemId) : null;
  const step = c?.steps.find((s) => s.id === stepId);
  if (!c || !step || step.type !== 'open' || !(openGrades(c, step).length || (step.gate && lessonLeft(c)))) throw new PlayerError(404, 'task not found');
  return { c, step };
}

// the task page: the task, the scenario of the next answer, the tries, and the grade conversations of this task
export function raiseView(eid: string, itemId: unknown, stepId: unknown) {
  const { c, step } = raiseCtx(eid, itemId, stepId);
  const best = bestGrade(openGrades(c, step)) ?? null;
  const { variant, needsVariant } = variantFor(eid, c, step);
  return {
    item: { id: c.item.id, title: c.item.title }, step: publicStep(c, step), label: stepLabel(step), passMark: c.p.passMark,
    scenario: variant?.scenario ?? null, needsVariant, best, canRaise: !best?.passed, current: c.item.id === c.p.position,
    threads: listThreads(eid).filter((t) => t.itemId === c.item.id && t.stepId === step.id && t.mode === 'grade').map((t) => ({
      id: t.id, messages: threadMessages(eid, t.id).map((m) => ({ role: m.role, text: m.text, at: m.at })),
    })),
  };
}

export function raiseAnswer(eid: string, itemId: unknown, stepId: unknown, text: unknown): { run: Run } {
  const { c, step } = raiseCtx(eid, itemId, stepId);
  if (typeof text !== 'string' || !text.trim()) throw new PlayerError(400, 'answer is required');
  if (openGrades(c, step).some((g) => g.passed)) throw new PlayerError(409, 'already-passed');
  needCredits(c.p.userId);
  if (isBusy(eid)) throw new PlayerError(409, 'busy');
  const { variant, needsVariant } = variantFor(eid, c, step);
  if (needsVariant) throw new PlayerError(409, 'variant-needed');
  const scenario = variant?.scenario ?? stepLabel(step);
  const pub = publishRubric(eid, {
    gateId: c.item.id, stepId: step.id, kind: step.kind, scenario, items: step.rubric.map((r) => ({ name: r.name, max: r.max })),
  });
  if (!pub.ok) throw new PlayerError(409, pub.text);
  const assessmentId = pub.text.match(/Rubric published as (\S+)\./)![1];
  const t = createThread(eid, { itemId: c.item.id, stepId: step.id, mode: 'grade', assessmentId });
  // a task of the current lesson may finish it (its last gated step passing); an earlier lesson's never moves the position
  return { run: runThread(eid, t, text, scenario, c.item.id === c.p.position) };
}

// the gated step has used every written scenario: the AI writes the next one in a one-shot thread
export function newVariant(eid: string): { run: Run } {
  const c = needCtx(eid);
  const step = c.steps[currentIndex(eid, c)];
  if (step.type !== 'open' || !variantFor(eid, c, step).needsVariant) throw new PlayerError(409, 'no-variant-needed');
  needCredits(c.p.userId);
  if (isBusy(eid)) throw new PlayerError(409, 'busy');
  const t = createThread(eid, { itemId: c.item.id, stepId: step.id, mode: 'variant' });
  return { run: runThread(eid, t, null, null) };
}

const ASK_MODES: ThreadMode[] = ['ask', 'explain', 'reason'];

export function startThread(eid: string, stepId: unknown, mode: unknown, message: unknown): { run: Run } {
  const c = needCtx(eid);
  const step = c.steps.find((s) => s.id === stepId);
  if (!step) throw new PlayerError(404, 'step not found');
  if (!ASK_MODES.includes(mode as ThreadMode)) throw new PlayerError(400, 'mode must be ask, explain or reason');
  if (typeof message !== 'string' || !message.trim()) throw new PlayerError(400, 'message is required');
  needCredits(c.p.userId);
  if (isBusy(eid)) throw new PlayerError(409, 'busy');
  const t = createThread(eid, { itemId: c.item.id, stepId: step.id, mode: mode as ThreadMode });
  return { run: runThread(eid, t, message, currentOpenVariant(eid, c, step)) };
}

export function continueThread(eid: string, tid: string, message: unknown): { run: Run } {
  const t = getThread(eid, tid);
  if (!t || t.mode === 'variant' || t.mode === 'week') throw new PlayerError(404, 'thread not found');
  if (typeof message !== 'string' || !message.trim()) throw new PlayerError(400, 'message is required');
  if (isBusy(eid)) throw new PlayerError(409, 'busy');
  if (t.mode === 'drill') {       // a follow-up about a drill: no step, and the lesson never moves
    needCredits(getProgress(eid)!.userId);
    return { run: runThread(eid, t, message, null, false) };
  }
  const c = ctxFor(eid, t.itemId);
  if (!c) throw new PlayerError(404, 'thread not found');
  needCredits(c.p.userId);
  const step = c.steps.find((s) => s.id === t.stepId)!;
  // a grade thread keeps the scenario it was graded on, not the next attempt's
  const graded = c.attempts.find((a): a is Rubric => a.type === 'rubric' && a.assessmentId === t.assessmentId);
  return { run: runThread(eid, t, message, graded?.scenario ?? currentOpenVariant(eid, c, step)) };
}
