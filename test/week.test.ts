import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { loadCourse } from '../src/courses.ts';
import { createEnrollment, enrollmentDir, getProgress, readAttempts, readDrills, readWeekReviews, saveProgress } from '../src/enrollment.ts';
import { answer, next, taskGrades } from '../src/player.ts';
import type { Run } from '../src/player.ts';
import { certificateJson } from '../src/certificate.ts';
import { effectiveScores, gateStatus } from '../src/tools.ts';
import { drillAnswer, weekView, writeWeek } from '../src/week.ts';
import { buildSystemPrompt } from '../src/prompt.ts';
import { fakeInputs, fakeWeek } from '../src/engines/fake.ts';
import { createServer } from '../src/server.ts';
import { signedIn } from './helpers.ts';

// tests use fixture courses and a temp data folder, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let ID: string;
const play = async (r: { run: Run } | { checked: unknown }) => {
  const ev: any[] = [];
  await (r as { run: Run }).run((e) => ev.push(e));
  return ev;
};
const view = () => weekView(ID, 'l1') as any;
const reject = (fn: () => unknown, status: number) => assert.throws(fn, (e: any) => e.status === status);

// plays steps-demo lesson l1 to the end: the choice wrong first, the practice at 70, the gated assessment 60 then 95 (pass mark 90)
async function finishLesson() {
  next(ID); next(ID); next(ID);
  answer(ID, 'A'); next(ID);
  answer(ID, '900'); next(ID);
  await play(answer(ID, 'practice SCORE=70')); next(ID);
  await play(answer(ID, 'assessment SCORE=60'));
  await play(answer(ID, 'assessment again SCORE=95'));
  assert.equal(getProgress(ID)!.position, 'l2');
}

beforeEach(() => {
  process.env.AI_TUTOR_FAKE_ENGINE = '1';
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-week-'));
  fakeWeek.bad = 0;
  ID = createEnrollment(loadCourse('steps-demo'), 90, 'claude', 'sonnet', 'u1').id;
});

test('a lesson that is not finished, or has no steps, has no week review', async () => {
  reject(() => weekView(ID, 'l1'), 404);
  reject(() => writeWeek(ID, 'l1'), 404);
  await finishLesson();
  reject(() => weekView(ID, 'l2'), 404);          // chat-mode lesson
  reject(() => weekView(ID, 'nope'), 404);
});

test('before the review is written the data part is there and the AI part is null', async () => {
  await finishLesson();
  const v = view();
  assert.equal(v.ai, null);
  assert.equal(v.nextTitle, 'Plain lesson');
  assert.deepEqual(v.tasks.map((t: any) => [t.stepId, t.kind, t.tries, t.best, t.passed, t.skipped, t.canRaise]), [
    ['s6', 'practice', [70], 70, false, false, true],
    ['s7', 'assessment', [60, 95], 95, true, false, false],
  ]);
  assert.deepEqual([v.checks.total, v.checks.right, v.checks.wrong.map((c: any) => c.stepId)], [2, 1, ['s4']]);
  assert.equal(v.checks.wrong[0].question, 'Which is a throughput?');
  // weak points come from the best grade of each task: the 60 that was raised to 95 no longer counts
  assert.deepEqual(v.weak.map((w: any) => [w.stepId, w.name, w.earned, w.max, w.reasons]), [
    ['s6', 'Arithmetic', 30, 60, ['fake deduction (−30)']],
    ['s7', 'Arithmetic', 55, 60, ['fake deduction (−5)']],
  ]);
});

test('writing stores summary, recommendations and drills; New drills keeps the old ones as previous', async () => {
  await finishLesson();
  await play(writeWeek(ID, 'l1'));
  const stored = readWeekReviews(ID).l1;
  assert.match(stored.summary, /fake week summary/);
  assert.deepEqual(stored.recommendations.map((r) => r.stepId), ['s1', 's2']);
  assert.deepEqual(stored.drills.map((d) => [d.id, d.rubric.map((r) => r.max)]), [['d1', [60, 40]], ['d2', [60, 40]]]);
  assert.equal(stored.previous, undefined);
  assert.equal(view().ai.recommendations[0].stepTitle, 'Backlog');
  await play(writeWeek(ID, 'l1'));
  const again = readWeekReviews(ID).l1;
  assert.deepEqual(again.drills.map((d) => d.id), ['d3', 'd4']);
  assert.deepEqual(again.previous!.map((d) => d.id), ['d1', 'd2']);
});

test('invalid JSON is asked for once more; twice invalid is an error and nothing is stored', async () => {
  await finishLesson();
  fakeWeek.bad = 1;
  await play(writeWeek(ID, 'l1'));
  assert.ok(readWeekReviews(ID).l1);
  fs.rmSync(path.join(enrollmentDir(ID), 'week-reviews.json'));
  fakeWeek.bad = 2;
  const ev = await play(writeWeek(ID, 'l1')).catch((e) => [{ type: 'error', message: e.message }]);
  assert.match(ev.at(-1).message, /Could not write the review/);
  assert.equal(readWeekReviews(ID).l1, undefined);
  assert.equal(view().ai, null);         // the data sections still show
});

test('a drill answer is graded into drills.jsonl and changes no grade, gate, certificate or position', async () => {
  await finishLesson();
  await play(writeWeek(ID, 'l1'));
  const before = {
    attempts: fs.readFileSync(path.join(enrollmentDir(ID), 'attempts.jsonl'), 'utf8'),
    tasks: taskGrades(ID), scores: effectiveScores(readAttempts(ID)),
    gates: gateStatus(loadCourse('steps-demo'), getProgress(ID)!, readAttempts(ID)),
  };
  saveProgress({ ...getProgress(ID)!, position: 'completed' });
  const cert = certificateJson(ID);

  await play(drillAnswer(ID, 'l1', 'd1', 'my first drill answer SCORE=40'));
  await play(drillAnswer(ID, 'l1', 'd1', 'my better drill answer SCORE=90'));

  assert.deepEqual(readDrills(ID).map((g) => [g.drillId, g.total]), [['d1', 40], ['d1', 90]]);
  assert.equal(readDrills(ID)[0].items.length, 2);
  const d1 = view().ai.drills[0];
  assert.deepEqual([d1.tries, d1.best, d1.latest.feedback], [[40, 90], 90, 'fake drill feedback']);
  assert.equal(view().ai.drills[1].best, null);

  assert.equal(fs.readFileSync(path.join(enrollmentDir(ID), 'attempts.jsonl'), 'utf8'), before.attempts);
  assert.deepEqual(taskGrades(ID), before.tasks);
  assert.deepEqual(effectiveScores(readAttempts(ID)), before.scores);
  assert.deepEqual(gateStatus(loadCourse('steps-demo'), getProgress(ID)!, readAttempts(ID)), before.gates);
  assert.deepEqual(certificateJson(ID), cert);
  assert.equal(getProgress(ID)!.position, 'completed');
});

test('a drill the AI refuses to grade leaves no grade; unknown drills and empty answers are rejected', async () => {
  await finishLesson();
  await play(writeWeek(ID, 'l1'));
  await play(drillAnswer(ID, 'l1', 'd1', 'NOGRADE answer'));
  assert.deepEqual(readDrills(ID), []);
  reject(() => drillAnswer(ID, 'l1', 'd9', 'x'), 404);
  reject(() => drillAnswer(ID, 'l1', 'd1', '  '), 400);
});

test('the week prompt lists the weak points the app computed; the drill prompt carries its rubric; chat prompts do not carry the rules', async () => {
  await finishLesson();
  await play(writeWeek(ID, 'l1'));
  const week = fakeInputs.findLast((i) => /^Mode: week/m.test(i.systemPrompt))!.systemPrompt;
  assert.match(week, /# Weak points[^\n]*\n- /);
  assert.match(week, /Check "[^"]*" \(step s4\) was wrong first time/);
  assert.match(week, /Weak points \(the only ones to recommend and drill\)/);
  await play(drillAnswer(ID, 'l1', 'd2', 'answer'));
  const drill = fakeInputs.findLast((i) => /^Mode: drill/m.test(i.systemPrompt))!.systemPrompt;
  assert.match(drill, /Drill: d2/);
  assert.match(drill, /- Accuracy 60\n- Clarity 40/);
  assert.doesNotMatch(buildSystemPrompt(loadCourse('steps-demo'), getProgress(ID)!), /record_drill_grade/);
});

// ---- the routes ----
let server: http.Server;
after(() => { server?.close(); });

test('routes: GET, write (stream) and drill answer (stream); 404 for a lesson not finished', async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const user = signedIn(base);
  const eid = createEnrollment(loadCourse('steps-demo'), 90, 'claude', 'sonnet', user.id).id;
  ID = eid;
  assert.equal((await fetch(`${base}/api/enrollments/${eid}/week/l1`)).status, 404);
  await finishLesson();
  const got = await (await fetch(`${base}/api/enrollments/${eid}/week/l1`)).json() as any;
  assert.equal(got.ai, null);
  const written = await (await fetch(`${base}/api/enrollments/${eid}/week/l1/write`, { method: 'POST', body: '{}' })).text();
  assert.match(written, /"type":"done"/);
  assert.doesNotMatch(written, /fake week summary/);       // the raw JSON never streams to the page
  const drill = await (await fetch(`${base}/api/enrollments/${eid}/week/l1/drill/d1/answer`, { method: 'POST', body: JSON.stringify({ answer: 'SCORE=70' }) })).text();
  assert.match(drill, /"type":"done"/);
  const after = await (await fetch(`${base}/api/enrollments/${eid}/week/l1`)).json() as any;
  assert.equal(after.ai.drills[0].best, 70);
  // the lesson record does not show the review's conversations
  const rec = await (await fetch(`${base}/api/enrollments/${eid}/items/l1`)).json() as any;
  assert.ok(!rec.messages.some((m: any) => /fake week summary|fake drill/.test(m.text)));
  assert.equal((await fetch(`${base}/api/enrollments/${eid}/week/l2`)).status, 404);
});
