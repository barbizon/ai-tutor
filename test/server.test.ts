import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { createServer } from '../src/server.ts';
import { signedIn } from './helpers.ts';
import { appendAttempt, appendCorrection, appendMessage, enrollmentDir, readActivity, writeCheckpoint } from '../src/enrollment.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let server: http.Server;
let base: string;

before(async () => {
  process.env.AI_TUTOR_FAKE_ENGINE = '1';
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  signedIn(base);
});
after(() => { server.close(); });

const post = (url: string, body: unknown) => fetch(base + url, { method: 'POST', body: JSON.stringify(body) });
const json = async (url: string) => (await fetch(base + url)).json() as Promise<any>;
const events = async (res: Response) =>
  (await res.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')));

const settings = { passMark: 90, engine: 'claude', model: 'sonnet' };
const enroll = async (courseId: string, body: unknown = settings) => (await (await post(`/api/courses/${courseId}/enroll`, body)).json()) as { id: string; runNumber: number };
const courseOf = async (id: string) => (await json('/api/courses')).find((x: any) => x.id === id);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let eggs: string;

test('course list shows boiled-eggs with no runs yet', async () => {
  assert.deepEqual((await courseOf('boiled-eggs')).runs, []);
});

test('enroll validates the pass mark and returns the new run id', async () => {
  assert.equal((await post('/api/courses/boiled-eggs/enroll', { ...settings, passMark: 150 })).status, 400);
  const run = await enroll('boiled-eggs');
  eggs = run.id;
  assert.match(eggs, /^boiled-eggs-\d{8}-\d{6}/);
  assert.equal(run.runNumber, 1);
  const d = await json(`/api/enrollments/${eggs}`);
  assert.equal(d.enrollment.passMark, 90);
  assert.equal(d.enrollment.position, 'l1');
  assert.equal(d.enrollment.courseId, 'boiled-eggs');
  const runs = (await courseOf('boiled-eggs')).runs;
  assert.deepEqual(runs.map((r: any) => [r.id, r.runNumber, r.binnedAt, r.percent]), [[eggs, 1, null, 0]]);
});

test('settings can change the pass mark', async () => {
  const r = await fetch(base + `/api/enrollments/${eggs}/settings`, { method: 'PATCH', body: JSON.stringify({ passMark: 85 }) });
  assert.equal(r.status, 200);
  assert.equal((await json(`/api/enrollments/${eggs}`)).enrollment.passMark, 85);
});

test('an unknown enrollment is 404', async () => {
  assert.equal((await fetch(base + '/api/enrollments/nope')).status, 404);
  assert.equal((await post('/api/enrollments/nope/turn', { message: null })).status, 404);
});

test('a turn streams text then done, and history is stored', async () => {
  const ev = await events(await post(`/api/enrollments/${eggs}/turn`, { message: null }));
  assert.ok(ev.some((e) => e.type === 'text'));
  assert.equal(ev.at(-1).type, 'done');
  const d = await json(`/api/enrollments/${eggs}`);
  assert.equal(d.messages.filter((m: any) => m.role === 'tutor').length, 1);
});

test('a second turn while one streams gets 409', async () => {
  const first = post(`/api/enrollments/${eggs}/turn`, { message: 'SLOW one' });
  await sleep(0);
  const second = await post(`/api/enrollments/${eggs}/turn`, { message: 'two' });
  assert.equal(second.status, 409);
  await (await first).text();
});

test('a failing engine streams error then done', async () => {
  const ev = await events(await post(`/api/enrollments/${eggs}/turn`, { message: 'FAIL' }));
  assert.deepEqual(ev.map((e) => e.type).slice(-2), ['error', 'done']);
});

test('POST stop ends a streaming turn and forgets the session', async () => {
  eggs = (await enroll('boiled-eggs')).id;
  const turn = post(`/api/enrollments/${eggs}/turn`, { message: 'SLOW stop me' }).then((r) => r.text());
  await sleep(50);
  assert.equal((await post(`/api/enrollments/${eggs}/stop`, {})).status, 200);
  await turn;
  const d = await json(`/api/enrollments/${eggs}`);
  assert.equal(d.enrollment.session, null);
  assert.match(d.messages.at(-1).text, /\(stopped\)$/);
});

test('a client that disconnects mid-turn stops it', async () => {
  const ctl = new AbortController();
  const req = fetch(base + `/api/enrollments/${eggs}/turn`, { method: 'POST', body: JSON.stringify({ message: 'SLOW leave' }), signal: ctl.signal }).catch(() => {});
  await sleep(50);
  ctl.abort();
  await req;
  await sleep(100);
  const d = await json(`/api/enrollments/${eggs}`);
  assert.equal(d.enrollment.session, null);
  assert.match(d.messages.at(-1).text, /\(stopped\)$/);
  assert.equal((await post(`/api/enrollments/${eggs}/turn`, { message: 'next' })).status, 200);
});

test('bin, restore and delete forever', async () => {
  const id = 'deep-demo';
  const eid = (await enroll(id, { ...settings, passMark: 80 })).id;
  const find = async () => (await courseOf(id)).runs;
  assert.equal((await find())[0].binnedAt, null);

  assert.equal((await post(`/api/enrollments/${eid}/bin`, {})).status, 200);
  assert.ok((await find())[0].binnedAt);
  assert.equal((await json(`/api/enrollments/${eid}`)).enrollment.passMark, 80);   // data is kept

  assert.equal((await post(`/api/enrollments/${eid}/restore`, {})).status, 200);
  assert.equal((await find())[0].binnedAt, null);

  assert.equal((await fetch(base + `/api/enrollments/${eid}`, { method: 'DELETE' })).status, 200);
  assert.deepEqual(await find(), []);
  assert.equal((await fetch(base + `/api/enrollments/${eid}`, { method: 'DELETE' })).status, 404);
});

test('enrolling again starts a new run and leaves the old one untouched', async () => {
  const course = 'deep-demo';
  const first = (await enroll(course, { ...settings, passMark: 70 })).id;
  appendMessage(first, { role: 'tutor', text: 'old words', at: new Date().toISOString() });
  const second = await enroll(course, { ...settings, passMark: 95 });
  assert.notEqual(second.id, first);
  assert.equal(second.runNumber, 2);
  const old = await json(`/api/enrollments/${first}`);
  assert.equal(old.enrollment.passMark, 70);
  assert.deepEqual(old.messages.map((m: any) => m.text), ['old words']);
  const fresh = await json(`/api/enrollments/${second.id}`);
  assert.equal(fresh.enrollment.passMark, 95);
  assert.equal(fresh.messages.length, 0);
  assert.deepEqual((await courseOf(course)).runs.map((r: any) => r.runNumber), [1, 2]);
});

test('two runs have independent progress and attempts', async () => {
  const course = 'boiled-eggs';
  const rubric = [{ name: 'concepts', max: 20 }, { name: 'practical', max: 80 }];
  const a = (await enroll(course)).id;
  const b = (await enroll(course)).id;
  const at = new Date().toISOString();
  appendAttempt(a, { type: 'rubric', assessmentId: 'l1-a1', gateId: 'l1', kind: 'assessment', scenario: 's', items: rubric, at });
  appendAttempt(a, { type: 'grade', assessmentId: 'l1-a1', feedback: '', at, result: { total: 90, critical: false,
    items: [{ name: 'concepts', max: 20, earned: 20, deductions: [] }, { name: 'practical', max: 80, earned: 70, deductions: [] }] } });
  const da = await json(`/api/enrollments/${a}`);
  const db = await json(`/api/enrollments/${b}`);
  assert.equal(da.scores.length, 1);
  assert.equal(db.scores.length, 0);
  assert.equal(da.gates.l1, 'passed');
  assert.equal(db.gates.l1, 'open');
  const runs = (await courseOf(course)).runs.filter((r: any) => [a, b].includes(r.id));
  assert.deepEqual(runs.map((r: any) => r.percent), [100, 0]);
});

test('turn and stop on one run do not affect the other', async () => {
  const a = (await enroll('boiled-eggs')).id;
  const b = (await enroll('boiled-eggs')).id;
  const turnA = post(`/api/enrollments/${a}/turn`, { message: 'SLOW a' }).then((r) => r.text());
  await sleep(50);
  // b is not busy while a streams
  const evB = await events(await post(`/api/enrollments/${b}/turn`, { message: 'hello b' }));
  assert.equal(evB.at(-1).type, 'done');
  // stopping b does not stop a
  await post(`/api/enrollments/${b}/stop`, {});
  assert.doesNotMatch(await turnA, /stopped/);
  const da = await json(`/api/enrollments/${a}`);
  assert.equal(da.messages.filter((m: any) => m.role === 'tutor').length, 1);
  assert.doesNotMatch(da.messages.at(-1).text, /stopped/);
  assert.ok(da.enrollment.session);
  assert.equal((await json(`/api/enrollments/${b}`)).enrollment.session, null);

  // now stop a: b is unaffected
  const again = post(`/api/enrollments/${a}/turn`, { message: 'SLOW again' }).then((r) => r.text());
  await sleep(50);
  await post(`/api/enrollments/${a}/stop`, {});
  await again;
  assert.equal((await json(`/api/enrollments/${b}`)).messages.filter((m: any) => m.role === 'tutor').length, 1);
});

test('course detail carries the lesson stage', async () => {
  const d = await json(`/api/enrollments/${eggs}`);
  assert.deepEqual(d.stage, { name: 'learn', attempt: 0 });
});

test('binning one run leaves the other on the dashboard', async () => {
  const course = 'deep-demo';
  const ids = (await courseOf(course)).runs.map((r: any) => r.id);
  assert.equal(ids.length, 2);
  await post(`/api/enrollments/${ids[0]}/bin`, {});
  const mine = (await json('/api/dashboard')).courses.filter((c: any) => c.courseId === course);
  assert.deepEqual(mine.map((c: any) => [c.id, c.runNumber, c.runCount]), [[ids[1], 2, 2]]);
});

test('dashboard: percent, stoppedAt, grades and statuses, binned excluded', async () => {
  const id = 'boiled-eggs';
  const rubric = [{ name: 'concepts', max: 20 }, { name: 'practical', max: 80 }];
  const at = () => new Date().toISOString();
  // fresh run, nothing graded yet, no messages
  const eid = (await enroll(id, { ...settings, passMark: 80 })).id;
  const find = async () => (await json('/api/dashboard')).courses.find((c: any) => c.id === eid);

  let c = await find();
  assert.equal(c.percent, 0);
  assert.equal(c.stoppedAt, '');
  assert.deepEqual(c.grades.map((g: any) => [g.itemId, g.status, g.attempts]), [['l1', 'not-started', 0]]);

  // fallback: last tutor message, markdown stripped
  appendMessage(eid, { role: 'tutor', text: '## Hello\n**Boil** the eggs for `6` minutes.', at: at() });
  assert.equal((await find()).stoppedAt, 'Hello Boil the eggs for 6 minutes.');
  // the UI-only choices line is not part of the summary, but stays in the stored message
  appendMessage(eid, { role: 'tutor', text: 'Next: peak load.\n\n[[choices: Continue | Example first]]', at: at() });
  assert.equal((await find()).stoppedAt, 'Next: peak load.');

  // failed assessment, then a passing one
  appendAttempt(eid, { type: 'rubric', assessmentId: 'l1-a1', gateId: 'l1', kind: 'assessment', scenario: 's', items: rubric, at: at() });
  assert.equal((await find()).grades[0].status, 'in-progress');
  appendAttempt(eid, { type: 'grade', assessmentId: 'l1-a1', feedback: '', at: at(), result: { total: 72, critical: false,
    items: [{ name: 'concepts', max: 20, earned: 18, deductions: [] }, { name: 'practical', max: 80, earned: 54, deductions: [] }] } });
  c = await find();
  assert.equal(c.percent, 0);
  assert.equal(c.grades[0].status, 'retest');
  assert.equal(c.grades[0].latest.total, 72);
  assert.equal(c.grades[0].latest.passed, false);
  assert.deepEqual((await json(`/api/enrollments/${eid}`)).scores.map((x: any) => [x.gateId, x.attempt]), [['l1', 1]]);

  appendAttempt(eid, { type: 'rubric', assessmentId: 'l1-a2', gateId: 'l1', kind: 'assessment', scenario: 's', items: rubric, at: at() });
  appendAttempt(eid, { type: 'grade', assessmentId: 'l1-a2', feedback: '', at: at(), result: { total: 90, critical: false,
    items: [{ name: 'concepts', max: 20, earned: 20, deductions: [] }, { name: 'practical', max: 80, earned: 70, deductions: [] }] } });
  c = await find();
  assert.equal(c.percent, 100);
  const g = c.grades[0];
  assert.equal(g.status, 'passed');
  assert.equal(g.attempts, 2);
  assert.equal(g.best, 90);
  assert.equal(g.latest.total, 90);
  assert.deepEqual(g.latest.items, [{ name: 'concepts', earned: 20, max: 20 }, { name: 'practical', earned: 70, max: 80 }]);

  // checkpoint "Next" wins over the last message
  writeCheckpoint(eid, '# Checkpoint\n\n## Summary\nx\n\n## Next\nRetry the **soft** egg.\n');
  c = await find();
  assert.equal(c.stoppedAt, 'Retry the soft egg.');
  assert.equal(c.position.title, 'Boil your eggs');
  assert.equal(c.position.moduleTitle, 'Boiled eggs');

  const summary = (await json('/api/dashboard')).summary;
  assert.ok(summary.gatesPassed >= 1 && summary.gatesTotal >= summary.gatesPassed);

  // binned runs are left out
  await post(`/api/enrollments/${eid}/bin`, {});
  assert.equal(await find(), undefined);
});

test('current lesson messages only; item endpoint returns recap, key terms, grades and messages', async () => {
  const eid = (await enroll('boiled-eggs', { ...settings, passMark: 80 })).id;
  const at = () => new Date().toISOString();
  const dir = path.join(process.env.AI_TUTOR_DATA!, 'enrollments', eid);
  appendMessage(eid, { role: 'learner', text: 'about eggs', at: at() });               // tagged l1
  const rubric = [{ name: 'doneness', max: 60 }, { name: 'peel', max: 40 }];
  appendAttempt(eid, { type: 'rubric', assessmentId: 'l1-a1', gateId: 'l1', kind: 'assessment', scenario: 's', items: rubric, at: at() });
  const graded = (total: number, a: number, b: number, why: string) => ({ total, critical: false, items: [
    { name: 'doneness', max: 60, earned: a, deductions: a < 60 ? [{ reason: why, points: 60 - a }] : [] },
    { name: 'peel', max: 40, earned: b, deductions: b < 40 ? [{ reason: 'cracked', points: 40 - b }] : [] }] });
  appendAttempt(eid, { type: 'grade', assessmentId: 'l1-a1', feedback: '', at: at(), result: graded(70, 40, 30, 'too soft') });
  appendAttempt(eid, { type: 'correction', assessmentId: 'l1-a1', feedback: '', reason: 'timer was used', at: at(), result: graded(85, 50, 35, 'a bit soft') });
  fs.appendFileSync(path.join(dir, 'recaps.jsonl'), JSON.stringify({ itemId: 'l1', text: 'Showed timing.\nWeak: peel.', at: at() }) + '\n');
  // after leaving l1, only l2 messages show in the console
  let d = await json(`/api/enrollments/${eid}`);
  assert.deepEqual(d.messages.map((m: any) => m.text), ['about eggs']);
  const p = JSON.parse(fs.readFileSync(path.join(dir, 'progress.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'progress.json'), JSON.stringify({ ...p, position: 'l2' }));
  d = await json(`/api/enrollments/${eid}`);
  assert.deepEqual(d.messages, []);

  const item = await json(`/api/enrollments/${eid}/items/l1`);
  assert.deepEqual(item.item, { id: 'l1', title: 'Boil your eggs', kind: 'lesson' });
  assert.equal(item.recap, 'Showed timing.\nWeak: peel.');
  assert.deepEqual(item.keyTerms, ['Rolling boil', 'Ice bath']);
  assert.deepEqual(item.messages.map((m: any) => m.text), ['about eggs']);
  assert.equal(item.grades.length, 1);
  const g = item.grades[0];
  assert.deepEqual([g.assessmentId, g.kind, g.total, g.passed, g.critical, g.correctionReason], ['l1-a1', 'assessment', 85, true, false, 'timer was used']);
  assert.deepEqual(g.items[0], { name: 'doneness', earned: 50, max: 60, deductions: [{ reason: 'a bit soft', points: 10 }] });

  const l2 = await json(`/api/enrollments/${eid}/items/l2`);
  assert.deepEqual([l2.recap, l2.keyTerms, l2.grades, l2.messages], [null, [], [], []]);

  assert.equal((await fetch(`${base}/api/enrollments/${eid}/items/nope`)).status, 404);
});

test('insights: empty when nothing was corrected', async () => {
  const d = await json('/api/courses/two-modules/insights');
  assert.deepEqual([d.corrections.items, d.corrections.recent], [[], []]);
  assert.deepEqual(Object.values(d.corrections.totals), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(d.lessons, []);
  assert.deepEqual([d.summary.runs, d.summary.firstTryAccuracy, d.summary.avgGrade], [0, null, null]);
  assert.equal((await fetch(base + '/api/courses/nope/insights')).status, 404);
});

test('insights: lessons with hot steps, evidence and suggestions, plus the corrections block', async () => {
  const eid = (await enroll('steps-demo')).id;
  const at = new Date().toISOString();
  appendAttempt(eid, { type: 'step', itemId: 'l1', stepId: 's4', answer: 'A', correct: false, at });
  appendCorrection(eid, { itemId: 'l1', enrollmentId: eid, courseId: 'steps-demo', at, stepId: 's4', concept: 'rates', learnerSaid: 'x', correction: 'y', cause: 'misconception' });
  const d = await json('/api/courses/steps-demo/insights');
  assert.deepEqual(Object.keys(d), ['courseId', 'title', 'summary', 'credits', 'lessons', 'corrections', 'comments']);
  assert.deepEqual(Object.keys(d.summary), ['runs', 'firstTryAccuracy', 'avgGrade', 'activeSeconds', 'onScreen', 'timeKinds', 'tokens', 'rating']);
  assert.deepEqual([d.summary.runs, d.summary.firstTryAccuracy], [1, 0]);
  const [l] = d.lessons;
  assert.deepEqual([l.itemId, l.title, l.score, l.stepCount, l.quietSteps], ['l1', 'Queues', 5, 7, 6]);
  const s = l.steps[0];
  assert.deepEqual([s.stepId, s.type, s.score, s.firstTryWrong], ['s4', 'choice', 5, 1]);
  assert.deepEqual(s.wrongAnswers, [{ answer: 'A', text: 'Orders waiting', count: 1 }]);
  assert.ok(s.evidence.length >= 2 && Array.isArray(s.suggestions));
  assert.deepEqual(Object.keys(d.corrections), ['totals', 'items', 'recent']);
  assert.equal(d.corrections.items[0].count, 1);
});

test('insights aggregate two runs in course order, grouped by concept, with cause totals', async () => {
  const a = (await enroll('two-modules')).id;
  const b = (await enroll('two-modules')).id;
  await post(`/api/enrollments/${b}/bin`, {});             // a binned run still counts
  const log = (eid: string, itemId: string, concept: string, cause: string, n: number) => appendCorrection(eid, {
    itemId, enrollmentId: eid, courseId: 'two-modules', at: new Date(Date.UTC(2026, 10, n)).toISOString(),
    concept, learnerSaid: `said ${n}`, correction: `fix ${n}`, cause: cause as any });
  log(a, 'y1', 'Retries', 'slip', 1);                       // logged first, but y1 comes after x1 in the course
  log(a, 'x1', 'Idempotency', 'misconception', 2);
  log(b, 'x1', 'idempotency ', 'unclear-material', 3);      // same concept, other case and run
  log(b, 'x1', 'SLO', 'tutor-error', 4);
  log(b, 'x1', 'Idempotency', 'misconception', 5);
  log(b, 'x1', 'Idempotency', 'slip', 6);
  const d = await json('/api/courses/two-modules/insights');
  assert.deepEqual(d.corrections.items.map((i: any) => [i.itemId, i.count]), [['x1', 5], ['y1', 1]]);
  assert.deepEqual(d.corrections.totals, { 'unclear-material': 1, 'missing-prerequisite': 0, misconception: 2, slip: 2, 'tutor-error': 1, 'generated-variant': 0 });
  const idem = d.corrections.items[0].concepts[0];
  assert.deepEqual([idem.concept, idem.count], ['Idempotency', 4]);
  assert.deepEqual(idem.causes, { 'unclear-material': 1, 'missing-prerequisite': 0, misconception: 2, slip: 1, 'tutor-error': 0, 'generated-variant': 0 });
  assert.deepEqual(idem.examples.map((e: any) => [e.learnerSaid, e.run]), [['said 6', 'Take 2'], ['said 5', 'Take 2'], ['said 3', 'Take 2']]);
  assert.equal(d.corrections.recent.length, 6);
  assert.equal(d.corrections.recent[0].learnerSaid, 'said 6');
  assert.equal(d.corrections.recent[0].itemTitle, 'Lesson X1');
});

// ---- syllabus player API
const playerOf = (eid: string) => json(`/api/enrollments/${eid}/player`);
const act = (eid: string, what: string, body: unknown = {}) => post(`/api/enrollments/${eid}/player/${what}`, body);

test('player: state, Next, choice and short answers as JSON', async () => {
  const eid = (await enroll('steps-demo')).id;
  const s = await playerOf(eid);
  assert.deepEqual([s.mode, s.index, s.current.id, s.item.id], ['steps', 0, 's1', 'l1']);
  assert.equal((await act(eid, 'next')).status, 200);
  await act(eid, 'next'); await act(eid, 'next');
  assert.equal((await act(eid, 'next')).status, 409);
  assert.deepEqual(await (await act(eid, 'next')).json(), { error: 'step-not-done' });
  assert.deepEqual(await (await act(eid, 'answer', { answer: 'A' })).json(), { correct: false, why: 'Throughput is a rate.' });
  assert.deepEqual(await (await act(eid, 'answer', { answer: 'B' })).json(), { correct: true, why: 'Throughput is a rate.' });
  assert.deepEqual(await (await act(eid, 'answer', { answer: 'A' })).json(), { error: 'already-answered' });
  assert.equal((await act(eid, 'answer', {})).status, 400);
});

test('player: an open answer streams thread, text and done; the thread then takes follow-ups', async () => {
  const eid = (await enroll('steps-demo')).id;
  for (const step of ['next', 'next', 'next']) await act(eid, step);
  await act(eid, 'answer', { answer: 'B' }); await act(eid, 'next');
  await act(eid, 'answer', { answer: '900' }); await act(eid, 'next');
  const ev = await events(await act(eid, 'answer', { answer: 'SCORE=75 my estimate' }));
  assert.deepEqual(ev[0], { type: 'thread', id: 't1', mode: 'grade', stepId: 's6' });
  assert.ok(ev.some((e) => e.type === 'text'));
  assert.equal(ev.at(-1).type, 'done');
  const s = await playerOf(eid);
  assert.equal(s.steps[5].result.total, 75);
  assert.equal(s.canNext, true);                      // practice: Next is open; the grade can be raised later

  assert.equal((await events(await act(eid, 'thread/t1', { message: 'why?' }))).at(-1).type, 'done');
  await (await act(eid, 'thread/t1', { message: 'and?' })).text();
  const more = await act(eid, 'thread/t1', { message: 'one more' });
  assert.equal(more.status, 200);
  await more.text();
  assert.equal((await playerOf(eid)).threads[0].open, true);
});

test('player: starting a thread validates step, mode and message; a second AI call while one streams is busy', async () => {
  const eid = (await enroll('steps-demo')).id;
  assert.equal((await act(eid, 'thread', { stepId: 'nope', mode: 'ask', message: 'x' })).status, 404);
  assert.equal((await act(eid, 'thread', { stepId: 's1', mode: 'grade', message: 'x' })).status, 400);
  assert.equal((await act(eid, 'thread', { stepId: 's1', mode: 'ask', message: ' ' })).status, 400);
  const first = act(eid, 'thread', { stepId: 's1', mode: 'ask', message: 'SLOW question' });
  await sleep(0);
  const second = await act(eid, 'thread', { stepId: 's1', mode: 'explain', message: 'again' });
  assert.deepEqual([second.status, await second.json()], [409, { error: 'busy' }]);
  await (await first).text();
});

test('player: leaving mid-thread stops it and the thread can be continued', async () => {
  const eid = (await enroll('steps-demo')).id;
  const ctl = new AbortController();
  const req = fetch(base + `/api/enrollments/${eid}/player/thread`, { method: 'POST', signal: ctl.signal,
    body: JSON.stringify({ stepId: 's1', mode: 'ask', message: 'SLOW leave' }) }).catch(() => {});
  await sleep(50);
  ctl.abort();
  await req;
  await sleep(100);
  const t = (await playerOf(eid)).threads[0];
  assert.match(t.messages.at(-1).text, /\(stopped\)$/);
  assert.equal(t.open, true);
  assert.equal((await act(eid, 'thread/t1', { message: 'back' })).status, 200);
});

test('player: known terms skip their explain step; free chat is refused in steps mode', async () => {
  const eid = (await enroll('steps-demo')).id;
  const s = await (await act(eid, 'known', { term: 'Backlog' })).json();
  assert.equal(s.current.id, 's2');
  assert.equal((await act(eid, 'known', {})).status, 400);
  const turn = await post(`/api/enrollments/${eid}/turn`, { message: 'hello' });
  assert.deepEqual([turn.status, await turn.json()], [409, { error: 'steps-mode' }]);
});

test('player: a lesson without steps is chat mode, its player calls are refused, an unknown run is 404', async () => {
  const eid = (await enroll('boiled-eggs')).id;
  assert.equal((await playerOf(eid)).mode, 'chat');
  assert.deepEqual(await (await act(eid, 'next')).json(), { error: 'chat-mode' });
  assert.equal((await post(`/api/enrollments/${eid}/turn`, { message: null })).status, 200);
  assert.equal((await fetch(base + '/api/enrollments/nope/player')).status, 404);
});

test('player: the gated step ends the lesson through the API and the run detail keeps working', async () => {
  const eid = (await enroll('steps-demo')).id;
  for (const step of ['next', 'next', 'next']) await act(eid, step);
  await act(eid, 'answer', { answer: 'B' }); await act(eid, 'next');
  await act(eid, 'answer', { answer: '900' }); await act(eid, 'next');
  await (await act(eid, 'answer', { answer: 'practice' })).text(); await act(eid, 'next');
  await (await act(eid, 'answer', { answer: 'SCORE=50 first' })).text();
  const ev = await events(await act(eid, 'answer', { answer: 'SCORE=100 second' }));
  assert.deepEqual(ev.find((e) => e.type === 'advanced'), { type: 'advanced', from: 'l1', to: 'l2' });
  const d = await json(`/api/enrollments/${eid}`);
  assert.equal(d.enrollment.position, 'l2');
  assert.equal(d.gates.l1, 'passed');
  assert.equal((await playerOf(eid)).mode, 'chat');
});

test('the course list counts the lessons without a steps file', async () => {
  assert.equal((await courseOf('steps-demo')).missingSteps, 1);
});

test('/api/courses includes the category, empty when the course has none', async () => {
  assert.equal((await courseOf('boiled-eggs')).category, 'Cooking');
  assert.equal((await courseOf('deep-demo')).category, '');
});

test('player: POST stop (the leave beacon) ends a running thread turn', async () => {
  const eid = (await enroll('steps-demo')).id;
  const turn = act(eid, 'thread', { stepId: 's1', mode: 'ask', message: 'SLOW beacon' }).then((r) => r.text());
  await sleep(50);
  assert.equal((await post(`/api/enrollments/${eid}/stop`, {})).status, 200);
  await turn;
  const t = (await playerOf(eid)).threads[0];
  assert.match(t.messages.at(-1).text, /\(stopped\)$/);
});

// ---------- time on screen ----------

const beat = (eid: string, body: unknown) => post(`/api/enrollments/${eid}/active`, body);
// pretends the previous beat was `s` seconds ago
function beatWasAgo(eid: string, s: number) {
  const f = path.join(enrollmentDir(eid), 'activity.json');
  const a = JSON.parse(fs.readFileSync(f, 'utf8'));
  a.lastBeatAt = Date.now() - s * 1000;
  fs.writeFileSync(f, JSON.stringify(a));
}

test('active: the first beat adds nothing, later beats add the gap to the lesson and step', async () => {
  const eid = (await enroll('steps-demo')).id;
  assert.equal(readActivity(eid), null);
  assert.equal((await beat(eid, { itemId: 'l1', stepId: 's1' })).status, 200);
  assert.equal(readActivity(eid)!.total, 0);
  beatWasAgo(eid, 30);
  await beat(eid, { itemId: 'l1', stepId: 's1' });
  beatWasAgo(eid, 20);
  await beat(eid, { itemId: 'l1', stepId: 's2' });
  beatWasAgo(eid, 10);
  await beat(eid, { itemId: 'l1', stepId: null });
  const a = readActivity(eid)!;
  assert.ok(Math.abs(a.total - 60) < 1);
  assert.ok(Math.abs(a.items.l1.total - 60) < 1);
  assert.ok(Math.abs(a.items.l1.steps.s1 - 30) < 1);
  assert.ok(Math.abs(a.items.l1.steps.s2 - 20) < 1);   // the chat-mode beat (no step) counts for the lesson only
});

test('active: a gap over 45 s is a pause and counts nothing; a resume beat counts nothing', async () => {
  const eid = (await enroll('steps-demo')).id;
  await beat(eid, { itemId: 'l1', stepId: 's1' });
  beatWasAgo(eid, 46);
  await beat(eid, { itemId: 'l1', stepId: 's1' });
  assert.equal(readActivity(eid)!.total, 0);
  beatWasAgo(eid, 44);
  await beat(eid, { itemId: 'l1', stepId: 's1' });
  assert.ok(Math.abs(readActivity(eid)!.total - 44) < 1);   // just under the cap still counts
  beatWasAgo(eid, 20);
  await beat(eid, { itemId: 'l1', stepId: 's1', first: true });
  assert.ok(Math.abs(readActivity(eid)!.total - 44) < 1);
});

test('active: attribution is per lesson and step, and bad input is 400', async () => {
  const eid = (await enroll('steps-demo')).id;
  await beat(eid, { itemId: 'l1', stepId: 's1' });
  beatWasAgo(eid, 10);
  await beat(eid, { itemId: 'l2', stepId: 's9' });
  const a = readActivity(eid)!;
  assert.equal(a.items.l1?.total ?? 0, 0);
  assert.ok(Math.abs(a.items.l2.steps.s9 - 10) < 1);
  assert.equal((await beat(eid, { stepId: 's1' })).status, 400);
  assert.equal((await beat(eid, { itemId: 'l1', stepId: 5 })).status, 400);
  assert.equal((await beat('nope', { itemId: 'l1' })).status, 404);
});

test('GET /api/courses/:id returns the syllabus: outcomes, key terms and the step mix', async () => {
  const c = await json('/api/courses/steps-demo');
  assert.equal(c.title, 'Steps Demo');
  assert.equal(c.style, 'deep');
  const [l1, l2] = c.modules[0].items;
  assert.deepEqual({ id: l1.id, kind: l1.kind, gated: l1.gated, outcomes: l1.outcomes, keyTerms: l1.keyTerms }, { id: 'l1', kind: 'lesson', gated: true, outcomes: ['Compute a backlog.'], keyTerms: ['Backlog', 'Throughput'] });
  assert.equal(l1.steps.total, 7);
  assert.deepEqual(l1.steps.byType, { explain: 2, example: 1, choice: 1, short: 1, open: 2 });
  assert.equal(l2.steps, null);
});

test('GET /api/courses/:id lists exams with their rubric split; unknown course is 404', async () => {
  const c = await json('/api/courses/deep-demo');
  const exam = c.modules[0].items.find((i: any) => i.kind === 'exam');
  assert.deepEqual(exam.rubricSplit, { concepts: 20, practical: 45, risks: 20, defense: 15 });
  assert.equal(exam.steps, null);
  assert.equal((await fetch(base + '/api/courses/nope')).status, 404);
});
