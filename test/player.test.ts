import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import { appendNote, createEnrollment, enrollmentDir, getProgress, readCorrections, readParked, readRecaps, saveProgress } from '../src/enrollment.ts';
import { answer, continueThread, known, raiseAnswer, skipGate, raiseView, taskGrades, newVariant, next, playerState, startThread, stepButtons } from '../src/player.ts';
import { buildThreadPrompt } from '../src/prompt.ts';
import { getThread } from '../src/enrollment.ts';
import { loadSteps } from '../src/steps.ts';
import type { Run } from '../src/player.ts';
import { dashboardJson } from '../src/dashboard.ts';
import { parkQuestion } from '../src/tools.ts';
import { stopTurn } from '../src/session.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let ID: string;
const play = async (r: { run: Run } | { checked: unknown }) => {
  const ev: any[] = [];
  await (r as { run: Run }).run((e) => ev.push(e));
  return ev;
};
const state = () => playerState(ID) as any;
const reject = (fn: () => unknown, code: string) => assert.throws(fn, (e: any) => e.message === code && e.status !== undefined);

// plays the lesson up to step `id` (s1 explain, s2 explain, s3 example, s4 choice, s5 short, s6 practice, s7 gated)
async function walkTo(id: string) {
  const order = ['s1', 's2', 's3', 's4', 's5', 's6', 's7'];
  for (const s of order.slice(0, order.indexOf(id))) {
    assert.equal(state().current.id, s);
    if (s === 's4') answer(ID, 'B');
    if (s === 's5') answer(ID, '900');
    if (s === 's6') await play(answer(ID, 'my backlog estimate'));
    next(ID);
  }
}

beforeEach(() => {
  process.env.AI_TUTOR_FAKE_ENGINE = '1';
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  ID = createEnrollment(loadCourse('steps-demo'), 90, 'claude', 'sonnet', 'u1').id;
});

test('a lesson with steps starts at step 0; tutor-only fields are never in the state', () => {
  const s = state();
  assert.equal(s.mode, 'steps');
  assert.equal(s.index, 0);
  assert.deepEqual(s.steps.map((x: any) => [x.id, x.type, x.done]), [
    ['s1', 'explain', false], ['s2', 'explain', false], ['s3', 'example', false], ['s4', 'choice', false],
    ['s5', 'short', false], ['s6', 'open', false], ['s7', 'open', false],
  ]);
  assert.match(s.current.body, /backlog/);
  assert.deepEqual([s.threads, s.later, s.gate], [[], [], 'open']);
});

test('choice, short and open steps hide answer, accept, guidance, variants and notes', async () => {
  await walkTo('s4');
  assert.equal(state().current.answer, undefined);
  assert.equal(state().current.why, undefined);
  assert.equal(state().current.reason, true);
  answer(ID, 'A');
  assert.equal(state().current.answer, 'B');
  assert.equal(state().current.why, 'Throughput is a rate.');
  next(ID);
  assert.equal(state().current.accept, undefined);
  answer(ID, '900'); next(ID);
  await play(answer(ID, 'x')); next(ID);
  const open = state().current;
  assert.deepEqual(Object.keys(open).sort(), ['gate', 'id', 'kind', 'rubric', 'task', 'title', 'type']);
  assert.deepEqual(open.rubric[0], { name: 'Arithmetic', max: 60 });
  assert.equal(state().variant.id, 'v1');
});

test('explain and example need Next; choice and short need an answer first', async () => {
  next(ID);
  assert.equal(state().index, 1);
  next(ID); next(ID);
  assert.equal(state().current.id, 's4');
  reject(() => next(ID), 'step-not-done');
  assert.deepEqual(answer(ID, 'A'), { checked: { correct: false, why: 'Throughput is a rate.' } });
  // a wrong check can be tried again; once right it is done
  assert.deepEqual(stepButtons(ID, 'l1', 's4', 'ask'), ['Next', 'Try again (answer this check again on the step)', 'Ask the tutor']);
  assert.deepEqual(answer(ID, 'B'), { checked: { correct: true, why: 'Throughput is a rate.' } });
  assert.equal(state().steps[3].result.correct, true);
  reject(() => answer(ID, 'A'), 'already-answered');
  assert.deepEqual(stepButtons(ID, 'l1', 's4', 'ask'), ['Next', 'Ask the tutor']);
  next(ID);
  assert.deepEqual(answer(ID, '90'), { checked: { correct: false, why: '90 per minute times 10 minutes.' } });
  assert.equal(state().steps[4].result.correct, false);
  next(ID);
  assert.equal(state().current.id, 's6');
});

test('a choice answer must be one of the options, a short answer is checked with checkShort', async () => {
  await walkTo('s4');
  reject(() => answer(ID, 'Z'), 'unknown option');
  assert.deepEqual((answer(ID, 'B') as any).checked.correct, true);
  next(ID);
  assert.deepEqual((answer(ID, ' 900 requests ') as any).checked.correct, true);
});

test('Review 5: a known term skips its explain step, via the button and via a knows: note', () => {
  known(ID, 'Backlog');
  assert.equal(state().index, 1);
  assert.equal(state().current.id, 's2');
  appendNote(ID, 'knows: throughput, queues');
  assert.equal(state().current.id, 's3');
  assert.equal(getProgress(ID)!.stepIndex, 2);
});

test('a known term is skipped when Next reaches its step', () => {
  appendNote(ID, 'knows: Throughput');
  next(ID);
  assert.equal(state().current.id, 's3');
});

test('a grade thread: the app publishes the rubric, the AI grades, the step is done', async () => {
  await walkTo('s6');
  const ev = await play(answer(ID, 'SCORE=80 my estimate'));
  assert.deepEqual(ev.filter((e) => e.type === 'thread'), [{ type: 'thread', id: 't1', mode: 'grade', stepId: 's6' }]);
  const s = state();
  assert.deepEqual(s.steps[5].result, { assessmentId: 'l1-a1', total: 80, critical: false, passed: false, tries: [80], answer: 'SCORE=80 my estimate', latest: null });
  assert.equal(s.canNext, true);                         // practice: Next is open even below the pass mark
  assert.deepEqual(s.threads[0].messages.map((m: any) => m.role), ['learner', 'tutor']);
  assert.equal(s.threads[0].open, true);
  next(ID);
  assert.equal(state().current.id, 's7');
});

test('practice: fix it on the spot (same scenario), the best grade counts, Next is open all along; a pass does not end it', async () => {
  await walkTo('s6');
  await play(answer(ID, 'SCORE=25 first'));
  await play(answer(ID, 'SCORE=87 revised'));
  await play(answer(ID, 'SCORE=60 worse'));
  const r = state().steps[5].result;
  assert.deepEqual([r.total, r.tries], [87, [25, 87, 60]]);
  assert.equal(state().canNext, true);
  await play(answer(ID, 'SCORE=95 final'));
  assert.equal(state().steps[5].result.passed, true);
  // a passed step can still be answered again; a lower grade never replaces the best
  await play(answer(ID, 'SCORE=50 again'));
  assert.deepEqual([state().steps[5].result.total, state().steps[5].result.passed, state().steps[5].result.tries], [95, true, [25, 87, 60, 95, 50]]);
});

test('raise a grade later: a task of a finished step is answered from its own page; the position never moves', async () => {
  await walkTo('s6');
  await play(answer(ID, 'SCORE=25 first'));
  next(ID);
  assert.deepEqual(taskGrades(ID).map((t: any) => [t.stepId, t.best, t.canRaise]), [['s6', 25, true]]);
  const v = raiseView(ID, 'l1', 's6') as any;
  assert.deepEqual([v.step.id, v.best.total, v.canRaise, v.threads.length], ['s6', 25, true, 1]);
  reject(() => raiseView(ID, 'l1', 's4'), 'task not found');      // not a graded task
  await play(raiseAnswer(ID, 'l1', 's6', 'SCORE=96 fixed'));
  assert.equal(state().current.id, 's7');
  assert.deepEqual(taskGrades(ID).map((t: any) => [t.best, t.tries, t.canRaise]), [[96, [25, 96], false]]);
  reject(() => raiseAnswer(ID, 'l1', 's6', 'more'), 'already-passed');
});

test('every thread sees the lesson grades with deductions, and its own step\'s graded answer', async () => {
  await walkTo('s6');
  await play(answer(ID, 'SCORE=25 my first note'));
  await play(startThread(ID, 's6', 'ask', 'why is it still 25?'));
  const course = loadCourse('steps-demo');
  const steps = loadSteps(course, course.items[0])!;
  const ask = buildThreadPrompt(course, getProgress(ID)!, getThread(ID, 't2')!, steps[5], null);
  assert.match(ask, /# Grades in this lesson\n- Step s6 \(this step\), ".*": best 25\/100 \(1 graded attempt\) - not passed/);
  assert.match(ask, /The answer that was graded:\n    SCORE=25 my first note/);
  await play(answer(ID, 'SCORE=96 revised'));
  const later = buildThreadPrompt(course, getProgress(ID)!, getThread(ID, 't2')!, steps[5], null);
  assert.match(later, /best 96\/100 \(2 graded attempts\) - passed/);
  assert.match(later, /    SCORE=96 revised/);
});

test('a thread whose context changed (a new grade) starts a fresh AI session with the conversation so far', async () => {
  await walkTo('s6');
  await play(startThread(ID, 's6', 'ask', 'what counts as a good estimate?'));
  const first = getThread(ID, 't1')!.promptHash;
  await play(continueThread(ID, 't1', 'and the format?'));
  assert.equal(getThread(ID, 't1')!.promptHash, first);              // same context: the session is resumed
  await play(answer(ID, 'SCORE=40 my estimate'));                      // a grade lands in the thread's context
  await play(continueThread(ID, 't1', 'why 40?'));
  assert.notEqual(getThread(ID, 't1')!.promptHash, first);           // a fresh session started with the new prompt
});

test('Skip for now: a gated assessment can be left open; the next lesson starts; it is passed later from its task page', async () => {
  await walkTo('s7');
  reject(() => next(ID), 'step-not-done');
  const r = skipGate(ID) as any;
  assert.equal(r.advancedFrom, 'l1');
  assert.equal(getProgress(ID)!.position, 'l2');
  assert.deepEqual(taskGrades(ID).filter((t: any) => t.stepId === 's7').map((t: any) => [t.best, t.canRaise]), [[null, true]]);
  assert.equal((raiseView(ID, 'l1', 's7') as any).best, null);
  await play(raiseAnswer(ID, 'l1', 's7', 'SCORE=96 later'));
  assert.equal(getProgress(ID)!.position, 'l2');
  assert.deepEqual(taskGrades(ID).filter((t: any) => t.stepId === 's7').map((t: any) => [t.best, t.passed]), [[96, true]]);
});

test('a 5th learner message in an ask thread is accepted, the thread stays open', async () => {
  await walkTo('s4');
  await play(startThread(ID, 's4', 'ask', 'q1'));
  for (const q of ['q2', 'q3', 'q4', 'q5']) await play(continueThread(ID, 't1', q));
  assert.equal(state().threads[0].open, true);
  assert.equal(state().threads[0].messages.length, 10);
});

test('Review 1: leaving mid-thread keeps the transcript and the step; the thread continues', async () => {
  await walkTo('s4');
  await play(startThread(ID, 's4', 'ask', 'what is a rate?'));
  const first = state().threads[0];
  assert.deepEqual(first.messages.map((m: any) => m.role), ['learner', 'tutor']);

  // a stopped turn: the learner leaves while the AI answers
  const run = startThread(ID, 's4', 'ask', 'SLOW second question').run;
  const pending = run(() => {});
  await new Promise((r) => setTimeout(r, 50));
  await stopTurn(ID);
  await pending;
  const s = state();
  assert.equal(s.index, 3);                              // the step position is kept
  const stopped = s.threads[1];
  assert.deepEqual(stopped.messages.map((m: any) => m.role), ['learner', 'tutor']);
  assert.match(stopped.messages[1].text, /\(stopped\)$/);
  assert.equal(stopped.open, true);
  await play(continueThread(ID, 't2', 'back again'));
  assert.deepEqual(state().threads[1].messages.map((m: any) => m.role), ['learner', 'tutor', 'learner', 'tutor']);
});

test('park_question puts the question on the Later list', async () => {
  parkQuestion(ID, { question: 'What is Kafka?' });
  assert.deepEqual(state().later.map((q: any) => q.text), ['What is Kafka?']);
  assert.equal(readParked(ID)[0].itemId, 'l1');
});

test('Review 3: failed twice with 2 variants, the third attempt uses an AI-written scenario, logged as generated-variant', async () => {
  await walkTo('s7');
  assert.equal(state().variant.id, 'v1');
  // an answer the tutor does not grade (written for another scenario) does not use the scenario up
  await play(answer(ID, 'NOGRADE wrong scenario'));
  assert.equal(state().variant.scenario, 'A call centre with 50 calls/min arriving and 20 handled.');
  await play(answer(ID, 'SCORE=60 first'));
  assert.equal(state().variant.id, 'v2');
  assert.equal(getRubricScenario(1), 'A call centre with 50 calls/min arriving and 20 handled.');
  reject(() => next(ID), 'step-not-done');
  await play(answer(ID, 'SCORE=60 second'));
  assert.equal(getRubricScenario(2), 'A print queue with 30 jobs/min arriving and 5 printed.');
  assert.deepEqual([state().variant, state().needsVariant], [null, true]);
  reject(() => answer(ID, 'third'), 'variant-needed');

  await play(newVariant(ID));
  const gen = state().variant;
  assert.equal(gen.generated, true);
  assert.match(gen.scenario, /^\(fake tutor\)/);
  const corr = readCorrections(ID);
  assert.equal(corr.length, 1);
  assert.deepEqual([corr[0].cause, corr[0].itemId], ['generated-variant', 'l1']);
  reject(() => newVariant(ID), 'no-variant-needed');

  const ev = await play(answer(ID, 'SCORE=95 third'));
  assert.equal(getRubricScenario(3), gen.scenario);
  assert.ok(ev.some((e) => e.type === 'advanced' && e.from === 'l1' && e.to === 'l2'));
});

const getRubricScenario = (n: number) => {
  const lines = fs.readFileSync(path.join(enrollmentDir(ID), 'attempts.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return lines.filter((l) => l.type === 'rubric' && l.stepId === 's7')[n].scenario;
};

test('a passed gated last step advances the position, writes the recap from data and resets the step index', async () => {
  await walkTo('s7');
  appendNote(ID, 'knows: Backlog');
  await play(answer(ID, 'SCORE=70 first'));
  const ev = await play(answer(ID, 'SCORE=96 second'));
  assert.ok(ev.some((e) => e.type === 'advanced'));
  const p = getProgress(ID)!;
  assert.equal(p.position, 'l2');
  assert.equal(p.stepIndex, undefined);
  const recap = readRecaps(ID)[0];
  assert.equal(recap.itemId, 'l1');
  assert.match(recap.text, /Checks: 2\/2 correct\./);
  assert.match(recap.text, /Scores: 100, 70, 96\./);
  assert.match(recap.text, /Known terms: backlog\./);
  assert.equal(state().mode, 'chat');
});

test('a critical misconception does not pass the gate even with a high score', async () => {
  await walkTo('s7');
  const ev = await play(answer(ID, 'SCORE=99 CRITICAL'));
  assert.ok(!ev.some((e) => e.type === 'advanced'));
  assert.equal(state().steps[6].result.passed, false);
  assert.equal(getProgress(ID)!.position, 'l1');
});

test('Review 4: the pass mark is judged at its current value; it advances only when passed', async () => {
  await walkTo('s7');
  const ev = await play(answer(ID, 'SCORE=85 first'));
  assert.ok(!ev.some((e) => e.type === 'advanced'));      // 85 < 90
  assert.equal(state().canNext, false);
  reject(() => next(ID), 'step-not-done');
  saveProgress({ ...getProgress(ID)!, passMark: 80 });
  assert.equal(state().canNext, true);
  assert.equal(getProgress(ID)!.position, 'l1');           // nothing happens by itself
  const r = next(ID) as any;
  assert.equal(r.advancedFrom, 'l1');
  assert.equal(getProgress(ID)!.position, 'l2');
});

test('a lesson without a steps file is in chat mode and the player calls are refused', () => {
  saveProgress({ ...getProgress(ID)!, position: 'l2' });
  assert.deepEqual(state(), { mode: 'chat', item: { id: 'l2', title: 'Plain lesson', kind: 'lesson', gated: false } });
  reject(() => next(ID), 'chat-mode');
});

test('the dashboard shows the current step title as the stopped-at line', async () => {
  const row = () => (dashboardJson('u1').courses.find((c) => c.id === ID) as any).stoppedAt;
  assert.equal(row(), 'Backlog');
  await walkTo('s4');
  assert.equal(row(), 'Which is a throughput?');
});

test('the tutor is told exactly which buttons are on the screen: an answered short step has no answer button', async () => {
  await walkTo('s5');
  assert.deepEqual(stepButtons(ID, 'l1', 's5', 'ask'), ['the answer box with "Check" on the step (checked at once)', 'Ask the tutor']);
  answer(ID, '1');                                         // wrong: it can be tried again on the step
  assert.deepEqual(stepButtons(ID, 'l1', 's5', 'ask'), ['Next', 'Try again (answer this check again on the step)', 'Ask the tutor']);
  await play(startThread(ID, 's5', 'ask', 'how is it calculated?'));
  const course = loadCourse('steps-demo');
  const prompt = buildThreadPrompt(course, getProgress(ID)!, getThread(ID, 't1')!, loadSteps(course, course.items[0])![4], null, stepButtons(ID, 'l1', 's5', 'ask'));
  assert.match(prompt, /# Buttons on the learner's screen now\n- Next\n- Try again \(answer this check again on the step\)\n- Ask the tutor\n/);
  next(ID);
  assert.deepEqual(stepButtons(ID, 'l1', 's6', 'ask'), ['Write answer', 'Ask the tutor']);
  assert.deepEqual(stepButtons(ID, 'l1', 's6', 'grade'), ['Write a new answer', 'Ask the tutor']);
  assert.deepEqual(stepButtons(ID, 'l1', 's5', 'ask'), ['none on this step: it is finished and the learner is further on']);
});
