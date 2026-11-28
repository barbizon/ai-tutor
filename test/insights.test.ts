import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stringify } from 'yaml';
import { loadCourse } from '../src/courses.ts';
import {
  appendAttempt, appendCorrection, recordBeat, enrollmentDir, appendMessage, appendNote, appendParked, createEnrollment, saveProgress, saveThread,
} from '../src/enrollment.ts';
import type { Cause, ThreadMode } from '../src/enrollment.ts';
import { courseInsights, lessonInsightsText } from '../src/insights.ts';

// a small course of its own: two lessons with the same steps
const lessonSteps = stringify({ steps: [
  { id: 's1', type: 'explain', title: 'Backlog', term: 'Backlog', body: 'Work that waits.' },
  { id: 's2', type: 'choice', question: 'Which is a rate?', options: [{ key: 'A', text: 'Orders waiting' }, { key: 'B', text: 'Orders per minute' }, { key: 'C', text: 'Orders in total' }], answer: 'B', why: 'A rate is per time.' },
  { id: 's3', type: 'choice', question: 'Which is a rate, again?', options: [{ key: 'A', text: 'Orders per hour' }, { key: 'B', text: 'Orders waiting' }], answer: 'A', why: 'Per time.' },
  { id: 's4', type: 'open', kind: 'practice', task: 'Estimate a backlog.', rubric: [{ name: 'Arithmetic', max: 50 }, { name: 'Clarity', max: 50 }],
    variants: [{ id: 'v1', scenario: 'A call centre.' }] },
] });
let courses: string;
let n = 0;
const T = (min: number, day = 1) => new Date(Date.UTC(2026, 10, day, 10, min)).toISOString();

beforeEach(() => {
  courses = fs.mkdtempSync(path.join(os.tmpdir(), 'courses-'));
  process.env.AI_TUTOR_COURSES = courses;
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  fs.mkdirSync(path.join(courses, 'demo'));
  fs.writeFileSync(path.join(courses, 'demo', 'course.yaml'), stringify({ id: 'demo', title: 'Demo', modules: [{ id: 'm1', title: 'M', file: 'module.md',
    lessons: [{ id: 'l1', title: 'First', file: 'l1.md' }, { id: 'l2', title: 'Second', file: 'l2.md' }, { id: 'l3', title: 'Chat only', file: 'l3.md' }] }] }));
  for (const f of ['module.md', 'tutor.md', 'l1.md', 'l2.md', 'l3.md']) fs.writeFileSync(path.join(courses, 'demo', f), '# x\n');
  for (const l of ['l1', 'l2']) fs.writeFileSync(path.join(courses, 'demo', `${l}.steps.yaml`), lessonSteps);
});

const run = () => createEnrollment(loadCourse('demo'), 80, 'claude', 'sonnet').id;
const answer = (eid: string, stepId: string, a: string, correct: boolean, at: string, itemId = 'l1') =>
  appendAttempt(eid, { type: 'step', itemId, stepId, answer: a, correct, at });
function thread(eid: string, stepId: string, mode: ThreadMode, firstLearner: string, at: string, itemId = 'l1') {
  const id = `t${++n}`;
  saveThread(eid, { id, itemId, stepId, mode, sessionId: null, at });
  appendMessage(eid, { role: 'learner', text: firstLearner, at, itemId, threadId: id });
  appendMessage(eid, { role: 'tutor', text: 'an answer', at, itemId, threadId: id });
}
const correction = (eid: string, cause: Cause, concept: string, at: string, stepId?: string, itemId = 'l1') =>
  appendCorrection(eid, { itemId, enrollmentId: eid, courseId: 'demo', at, ...(stepId ? { stepId } : {}), concept, learnerSaid: 'said ' + concept, correction: 'fix ' + concept, cause });
function graded(eid: string, id: string, earned: [number, number], at: string, deductions: string[] = [], scenario = 'A call centre.') {
  appendAttempt(eid, { type: 'rubric', assessmentId: id, gateId: 'l1', stepId: 's4', kind: 'practice', scenario, items: [{ name: 'Arithmetic', max: 50 }, { name: 'Clarity', max: 50 }], at });
  appendAttempt(eid, { type: 'grade', assessmentId: id, feedback: '', at, result: { total: earned[0] + earned[1], critical: false, items: [
    { name: 'Arithmetic', max: 50, earned: earned[0], deductions: deductions.map((reason) => ({ reason, points: 5 })) },
    { name: 'Clarity', max: 50, earned: earned[1], deductions: [] }] } });
}
const stepOf = (d: ReturnType<typeof courseInsights>, lesson: string, step: string) => d.lessons.find((l) => l.itemId === lesson)!.steps.find((s) => s.stepId === step)!;
const rules = (s: { suggestions: { rule: string }[] }) => s.suggestions.map((x) => x.rule).sort();

test('per-step aggregation over every run, binned ones too', () => {
  const [a, b, c] = [run(), run(), run()];
  saveProgress({ ...(createEnrollment(loadCourse('demo'), 80, 'claude', 'sonnet')), binnedAt: T(0) });
  answer(a, 's2', 'A', false, T(1)); answer(a, 's3', 'A', true, T(2));
  answer(b, 's2', 'A', false, T(1, 2)); answer(b, 's3', 'B', false, T(2, 2));
  answer(c, 's2', 'B', true, T(1, 3));
  thread(a, 's2', 'ask', 'Is a queue a rate?', T(1)); thread(b, 's2', 'ask', 'why not total?', T(3, 2));
  thread(a, 's1', 'explain', 'Explain this differently.', T(0)); thread(a, 's2', 'reason', 'because', T(1));
  appendNote(a, 'knows: Backlog'); appendParked(a, { itemId: 'l1', text: 'What is Little’s law?', at: T(5) });
  const d = courseInsights('demo');
  assert.equal(d.summary.runs, 4);
  const s2 = stepOf(d, 'l1', 's2');
  assert.deepEqual([s2.attempts, s2.firstTryWrong, s2.askThreads, s2.reasonThreads, s2.explainThreads], [3, 2, 2, 1, 0]);
  assert.deepEqual(s2.wrongAnswers, [{ answer: 'A', text: 'Orders waiting', count: 2 }]);
  assert.deepEqual(s2.questions, ['why not total?', 'Is a queue a rate?']);          // latest first
  assert.equal(s2.score, 2 * 3 + 2 * 2);
  const s1 = stepOf(d, 'l1', 's1');
  assert.deepEqual([s1.explainThreads, s1.knownSkips, s1.score], [1, 1, 2]);
  assert.deepEqual(d.lessons[0].parked, ['What is Little’s law?']);
  // first-try accuracy: s2 1 of 3 right, s3 0 of 2... a: s2 wrong, s3 right; b: both wrong; c: s2 right = 2 of 5
  assert.equal(d.summary.firstTryAccuracy, 40);
});

test('lessons and steps are sorted by score; zero-score steps are counted, not listed; chat lessons list only parked questions', () => {
  const a = run();
  answer(a, 's2', 'A', false, T(1)); answer(a, 's3', 'B', false, T(2));
  thread(a, 's3', 'ask', 'q1', T(3)); thread(a, 's3', 'ask', 'q2', T(3));
  answer(a, 's2', 'A', false, T(1), 'l2');
  appendParked(a, { itemId: 'l3', text: 'off topic', at: T(9) });
  const d = courseInsights('demo');
  assert.deepEqual(d.lessons.map((l) => [l.itemId, l.score]), [['l1', 3 + 7], ['l2', 3], ['l3', 0]]);
  const l1 = d.lessons[0];
  assert.deepEqual(l1.steps.map((s) => [s.stepId, s.score]), [['s3', 7], ['s2', 3]]);
  assert.deepEqual([l1.stepCount, l1.quietSteps], [4, 2]);
  assert.equal(d.lessons[2].steps.length, 0);
});

test('the score weights', () => {
  const a = run();
  answer(a, 's2', 'A', false, T(1));                                                    // 3
  thread(a, 's2', 'explain', 'Explain this differently.', T(1)); thread(a, 's2', 'ask', 'q', T(1));   // 2 + 2
  graded(a, 'l1-a1', [20, 50], T(10));                                                  // Arithmetic 40% -> 3
  for (const c of ['unclear-material', 'missing-prerequisite', 'misconception', 'slip', 'tutor-error', 'generated-variant'] as Cause[]) {
    correction(a, c, c, T(11), 's2');                                                   // 3 + 3 + 2 + 0 + 2 + 1
  }
  correction(a, 'misconception', 'on the lesson', T(12));                               // no step: lesson only, 2
  const d = courseInsights('demo');
  assert.equal(stepOf(d, 'l1', 's2').score, 3 + 2 + 2 + 3 + 3 + 2 + 0 + 2 + 1);
  assert.equal(stepOf(d, 'l1', 's4').score, 3);
  assert.equal(d.lessons[0].score, 3 + 2 + 2 + 3 + 3 + 2 + 0 + 2 + 1 + 3 + 2);
  assert.equal(d.corrections.recent.length, 7);
});

test('open steps: rubric averages, grouped deductions, retries, variants', () => {
  const a = run(), b = run();
  graded(a, 'l1-a1', [20, 10], T(10), ['No units', 'no units ', 'Wrong total']);
  graded(a, 'l1-a2', [30, 20], T(20), ['No units'], 'something the AI wrote');
  graded(b, 'l1-a1', [50, 50], T(10));
  const o = stepOf(courseInsights('demo'), 'l1', 's4').open!;
  assert.equal(o.graded, 3);
  assert.deepEqual(o.items, [{ name: 'Arithmetic', avgPct: 67, graded: 3 }, { name: 'Clarity', avgPct: 53, graded: 3 }]);
  assert.deepEqual(o.deductions, [{ reason: 'No units', count: 3 }, { reason: 'Wrong total', count: 1 }]);
  assert.deepEqual([o.retries, o.variantsUsed, o.aiVariants], [1, 2, 0]);
});

test('AI-generated variants are counted from variant threads', () => {
  const a = run();
  graded(a, 'l1-a1', [20, 20], T(10));
  thread(a, 's4', 'variant', 'Write the new scenario now.', T(11));
  assert.equal(stepOf(courseInsights('demo'), 'l1', 's4').open!.aiVariants, 1);
});

test('corrections attach to their step, else to the lesson', () => {
  const a = run();
  correction(a, 'misconception', 'rates', T(1), 's2');
  correction(a, 'slip', 'typo', T(2));
  correction(a, 'misconception', 'ghost', T(3), 'gone');          // a step that no longer exists: the lesson
  const d = courseInsights('demo');
  assert.deepEqual(stepOf(d, 'l1', 's2').corrections.map((c) => c.concept), ['rates']);
  assert.deepEqual(d.lessons[0].corrections.map((c) => c.concept), ['typo', 'ghost']);
  assert.equal(d.corrections.totals.misconception, 2);
});

test('time on a step ignores gaps over 30 minutes', () => {
  const a = run();
  thread(a, 's1', 'explain', 'Explain this differently.', T(0));
  answer(a, 's2', 'A', false, T(2));              // 2 min after the s1 thread
  answer(a, 's3', 'B', false, T(40));             // 38 min later: away
  const d = courseInsights('demo');
  assert.equal(stepOf(d, 'l1', 's2').avgSeconds, 120);
  assert.equal(stepOf(d, 'l1', 's3').avgSeconds, null);
  assert.equal(d.summary.activeSeconds, 120);     // the away gap is not counted either
});

// ---- suggestion rules: each fires on its evidence and not without it

test('a same answer, right on a later step, is not taken as a wording problem', () => {
  const a = run();
  answer(a, 's2', 'A', false, T(1)); answer(a, 's3', 'A', true, T(2));   // different questions can share an answer
  assert.deepEqual(rules(stepOf(courseInsights('demo'), 'l1', 's2')), []);
});

test('rule distractor: needs two wrong answers and one option behind most of them', () => {
  const [a, b, c] = [run(), run(), run()];
  answer(a, 's2', 'A', false, T(1)); answer(b, 's2', 'A', false, T(1));
  let s2 = stepOf(courseInsights('demo'), 'l1', 's2');
  assert.deepEqual(rules(s2), ['distractor']);
  assert.match(s2.suggestions[0].text, /Option A is a tempting distractor/);
  assert.match(s2.suggestions[0].evidence[0], /2 of 2 wrong answers were A/);
  answer(c, 's2', 'C', false, T(1));                                         // 2 of 3 is still most
  assert.deepEqual(rules(stepOf(courseInsights('demo'), 'l1', 's2')), ['distractor']);
  const d = run();
  answer(d, 's2', 'C', false, T(1));                                         // 2 of 4: no majority
  s2 = stepOf(courseInsights('demo'), 'l1', 's2');
  assert.deepEqual(rules(s2), []);
  const solo = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  process.env.AI_TUTOR_DATA = solo;
  answer(run(), 's2', 'A', false, T(1));                                     // a single wrong answer is no pattern
  assert.deepEqual(rules(stepOf(courseInsights('demo'), 'l1', 's2')), []);
});

test('rule explain: fires on "Explain differently" only', () => {
  const a = run();
  thread(a, 's1', 'ask', 'a question', T(0));
  let d = courseInsights('demo');
  assert.deepEqual(rules(stepOf(d, 'l1', 's1')), []);
  thread(a, 's1', 'explain', 'Explain this differently.', T(1));
  d = courseInsights('demo');
  assert.deepEqual(rules(stepOf(d, 'l1', 's1')), ['explain']);
  assert.match(stepOf(d, 'l1', 's1').suggestions[0].text, /add an example or simplify/);
});

test('rule rubric: an item under 60% fires, 60% does not', () => {
  const a = run();
  graded(a, 'l1-a1', [30, 50], T(10));
  assert.deepEqual(courseInsights('demo').lessons, []);       // 60% is not low: nothing hot, nothing suggested
});

test('rule rubric: names the item that loses the points', () => {
  const a = run();
  graded(a, 'l1-a1', [29, 50], T(10));
  const s = stepOf(courseInsights('demo'), 'l1', 's4');
  assert.deepEqual(rules(s), ['rubric']);
  assert.match(s.suggestions[0].text, /lose most points on “Arithmetic”: add a worked example/);
  assert.match(s.suggestions[0].evidence[0], /averages 58%/);
});

test('rules from corrections: missing-prerequisite, tutor-error, unclear-material; slip and misconception suggest nothing', () => {
  const a = run();
  correction(a, 'missing-prerequisite', 'Little’s law', T(1), 's2');
  correction(a, 'tutor-error', 'grading', T(2), 's2');
  correction(a, 'unclear-material', 'rates', T(3), 's2');
  correction(a, 'misconception', 'queues', T(4), 's2');
  correction(a, 'slip', 'typo', T(5), 's2');
  const s2 = stepOf(courseInsights('demo'), 'l1', 's2');
  assert.deepEqual(rules(s2), ['missing-prerequisite', 'tutor-error', 'unclear-material']);
  assert.match(s2.suggestions.find((s) => s.rule === 'missing-prerequisite')!.text, /Teach “Little’s law” earlier/);
  assert.match(s2.suggestions.find((s) => s.rule === 'tutor-error')!.text, /Fix the tutor notes and grading guidance on “grading”/);

});

test('lesson-level suggestions: a correction without a step, and parked questions', () => {
  const a = run();
  correction(a, 'missing-prerequisite', 'Bayes', T(1));
  appendParked(a, { itemId: 'l1', text: 'what about caching?', at: T(2) });
  appendParked(a, { itemId: 'l1', text: 'what about caching?', at: T(3) });
  const l = courseInsights('demo').lessons[0];
  assert.deepEqual(l.suggestions.map((s) => s.rule), ['missing-prerequisite', 'parked']);
  assert.deepEqual(l.suggestions[1].evidence, ['“what about caching?”']);
  const text = lessonInsightsText(l);
  assert.match(text, /Learner evidence for lesson l1 \(First\)/);
  assert.match(text, /Teach “Bayes” earlier/);
});

test('no evidence, no suggestions, no lessons', () => {
  const a = run();
  answer(a, 's2', 'B', true, T(1)); answer(a, 's3', 'A', true, T(2));
  thread(a, 's2', 'reason', 'because', T(1));
  const d = courseInsights('demo');
  assert.deepEqual(d.lessons, []);
  assert.equal(d.summary.firstTryAccuracy, 100);
});

const activity = (eid: string, a: object) => fs.writeFileSync(path.join(enrollmentDir(eid), 'activity.json'), JSON.stringify({ lastBeatAt: 0, ...a }));

test('time comes from on-screen seconds when a run has them, not from event gaps', () => {
  const a = run();
  thread(a, 's1', 'explain', 'Explain this differently.', T(0));
  answer(a, 's2', 'A', false, T(2));             // the gaps would say 2 min
  activity(a, { total: 300, items: { l1: { total: 300, steps: { s2: 200, s3: 100 } } } });
  const d = courseInsights('demo');
  assert.equal(d.summary.activeSeconds, 300);
  assert.equal(d.summary.onScreen, true);
  assert.equal(stepOf(d, 'l1', 's2').avgSeconds, 200);
});

test('a step time averages over the runs that have it; old runs fall back to gaps', () => {
  const a = run(), b = run(), old = run();
  for (const e of [a, b, old]) answer(e, 's2', 'A', false, T(5));
  activity(a, { total: 100, items: { l1: { total: 100, steps: { s2: 100 } } } });
  activity(b, { total: 50, items: { l1: { total: 50, steps: { s2: 50 } } } });
  thread(old, 's1', 'explain', 'Explain.', T(0));   // gaps: 5 min to s2
  const d = courseInsights('demo');
  assert.equal(stepOf(d, 'l1', 's2').avgSeconds, (100 + 50 + 300) / 3);
  assert.equal(d.summary.activeSeconds, 100 + 50 + 300);
  assert.equal(d.summary.onScreen, false);          // one run is still measured by gaps
});

test('insights sum the time kinds of every run, closed and still open periods', () => {
  const a = run(), b = run();
  const t = Date.UTC(2026, 10, 26, 19, 10);
  // run a: 60 s learning + 30 s checks in one period, then a later period of 30 s exercise (still open)
  for (const [s, step] of [[0, 's1'], [30, 's1'], [60, 's1'], [90, 's2']] as const) recordBeat(a, 'l1', step, s === 0, t + s * 1000);
  recordBeat(a, 'l1', 's4', true, t + 600_000);
  recordBeat(a, 'l1', 's4', false, t + 630_000);
  // run b: a chat-mode lesson, 30 s
  recordBeat(b, 'l3', null, true, t);
  recordBeat(b, 'l3', null, false, t + 30_000);
  assert.deepEqual(courseInsights('demo').summary.timeKinds, { learning: 60, checks: 30, exercise: 30, assessment: 0, chat: 30 });
});

test('a run with no periods adds nothing to the time kinds', () => {
  const a = run();
  activity(a, { total: 300, items: {} });
  assert.deepEqual(courseInsights('demo').summary.timeKinds, { learning: 0, checks: 0, exercise: 0, assessment: 0, chat: 0 });
});
