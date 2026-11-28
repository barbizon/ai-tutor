import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-tokens-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { signIn, setRole } = await import('../src/users.ts');
const { getSettings } = await import('../src/settings.ts');
const { usedThisMonth, recordUsage } = await import('../src/usage.ts');
const { createEnrollment, getProgress } = await import('../src/enrollment.ts');
const { loadCourse } = await import('../src/courses.ts');
const { runTurn } = await import('../src/session.ts');
const { publishRubric } = await import('../src/tools.ts');
const { createThread, runThreadTurn } = await import('../src/threads.ts');
const { fakeModels } = await import('../src/engines/fake.ts');
const { getBuild } = await import('../src/builds.ts');

let server: http.Server;
let base: string;
const A = signIn('Ann', 'ann@x.test').id;     // the first user is admin
const B = signIn('Bob', 'bob@x.test').id;
setRole(B, 'author');
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const call = (who: string, method: string, url: string, body?: unknown) =>
  fetch(base + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { cookie: `ai_tutor_user=${who}` } });
const get = async (who: string, url: string) => (await call(who, 'GET', url)).json() as Promise<any>;
const noop = () => {};
const usageFile = () => path.join(process.env.AI_TUTOR_DATA!, 'usage.jsonl');

test('settings: defaults, admin PUT, validation, non-admins are refused', async () => {
  assert.deepEqual(getSettings(), { tutorModel: 'haiku', gradingModel: 'sonnet', builderModel: 'sonnet', monthlyTokens: 2000000, learnerCourseLimit: null, authorCourseLimit: null, authorCreateLimit: null });
  assert.deepEqual(await get(A, '/api/admin/settings'), getSettings());
  const next = { tutorModel: 'sonnet', gradingModel: 'opus', builderModel: 'haiku', monthlyTokens: 1000, learnerCourseLimit: null, authorCourseLimit: null, authorCreateLimit: null };
  assert.equal((await call(A, 'PUT', '/api/admin/settings', next)).status, 200);
  assert.deepEqual(getSettings(), next);
  assert.equal((await call(A, 'PUT', '/api/admin/settings', { ...next, tutorModel: 'gpt' })).status, 400);
  assert.equal((await call(B, 'GET', '/api/admin/settings')).status, 403);
  assert.equal((await call(B, 'PUT', '/api/admin/settings', next)).status, 403);
});

test('a new run gets the tutor model and a new build the builder model; a sent model is ignored', async () => {
  const run = await (await call(B, 'POST', '/api/courses/boiled-eggs/enroll', { passMark: 80, model: 'opus' })).json() as any;
  assert.equal(getProgress(run.id)!.model, 'sonnet');
  const b = await (await call(A, 'POST', '/api/builds', { title: 'T', description: 'd', category: 'c', model: 'opus' })).json() as any;
  assert.equal(getBuild(b.id)!.model, 'haiku');
});

test('a course build pauses before the next unit once the owner is out of tokens; resume is refused', async () => {
  const b = await (await call(B, 'POST', '/api/builds', { title: 'Paused', description: 'SLOW', category: 'c' })).json() as any;
  await (await call(B, 'POST', `/api/builds/${b.id}/turn`, { message: 'OUTLINE please' })).text();
  assert.equal((await call(B, 'POST', `/api/builds/${b.id}/approve`)).status, 200);
  recordUsage(B, { input: 100_000_000, output: 0 });          // runs out while the course unit is being written
  let build = getBuild(b.id)!;
  for (let i = 0; i < 100 && build.phase === 'generating'; i++) { await new Promise((r) => setTimeout(r, 25)); build = getBuild(b.id)!; }
  assert.equal(build.phase, 'stopped');
  assert.ok(build.units.filter((u) => u.id !== 'course').every((u) => u.status === 'todo'));
  assert.equal((await call(B, 'POST', `/api/builds/${b.id}/resume`)).status, 402);
});

test('a grading turn runs with the grading model, a normal turn and an ask thread with the tutor model', async () => {
  const course = loadCourse('boiled-eggs');
  const p = createEnrollment(course, 80, 'claude', 'old', B);
  fakeModels.length = 0;
  await runTurn(p.id, 'hello', noop);
  assert.equal(fakeModels.at(-1), 'sonnet');                 // tutorModel in this test
  assert.equal(publishRubric(p.id, { gateId: 'l1', kind: 'assessment', scenario: 's', items: [{ name: 'a', max: 100 }] }).ok, true);
  await runTurn(p.id, 'my answer', noop);
  assert.equal(fakeModels.at(-1), 'opus');                   // gradingModel

  const q = createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'old', B);
  const ask = createThread(q.id, { itemId: 'l1', stepId: 's6', mode: 'ask' });
  await runThreadTurn(q.id, ask.id, 'why?', null, noop);
  assert.equal(fakeModels.at(-1), 'sonnet');
  const grade = createThread(q.id, { itemId: 'l1', stepId: 's6', mode: 'grade' });
  await runThreadTurn(q.id, grade.id, 'my work', null, noop);
  assert.equal(fakeModels.at(-1), 'opus');
});

test('every AI turn is logged; only new input and output count, and only this month', () => {
  fs.rmSync(usageFile(), { force: true });
  recordUsage(B, { input: 100, output: 20 });
  fs.appendFileSync(usageFile(), JSON.stringify({ userId: B, at: '2020-01-05T00:00:00.000Z', input: 999, output: 999 }) + '\n');
  recordUsage(A, { input: 7, output: 3 });
  assert.equal(usedThisMonth(B), 120);
  assert.equal(usedThisMonth(A), 10);
});

test('a tutor turn adds the fake engine usage (10 new + 5 output) to the user', async () => {
  fs.rmSync(usageFile(), { force: true });
  const p = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'm', B);
  await runTurn(p.id, 'hi', noop);
  assert.equal(usedThisMonth(B), 15);
});

test('the session and /api/tokens report used and allowance; admins are unlimited', async () => {
  assert.deepEqual((await get(B, '/api/session')).tokens, { used: 15, allowance: 1000 });
  assert.deepEqual(await get(B, '/api/tokens'), { used: 15, allowance: 1000 });
  assert.deepEqual(await get(A, '/api/tokens'), { used: 0, allowance: null });
  const users = await get(A, '/api/admin/users');
  assert.deepEqual(users.map((u: any) => [u.tokensUsed, u.tokenAllowance]), [[0, null], [15, 1000]]);
});

test('at the limit AI routes return 402 no-tokens before the CLI; non-AI routes keep working', async () => {
  recordUsage(B, { input: 2000, output: 0 });
  const run = await (await call(B, 'POST', '/api/courses/boiled-eggs/enroll', { passMark: 80 })).json() as any;
  const before = fakeModels.length;
  const res = await call(B, 'POST', `/api/enrollments/${run.id}/turn`, { message: 'hi' });
  assert.equal(res.status, 402);
  assert.deepEqual(await res.json(), { error: 'no-tokens' });
  assert.equal((await call(B, 'POST', '/api/builds', { title: 'T', description: 'd', category: 'c' })).status, 402);
  assert.equal((await call(B, 'POST', '/api/builds/fill-steps', { courseId: 'steps-demo' })).status !== 200, true);
  assert.equal(fakeModels.length, before);

  // steps mode: a multiple-choice check is graded without the AI, so it still works; an open answer needs tokens
  const q = await (await call(B, 'POST', '/api/courses/steps-demo/enroll', { passMark: 80 })).json() as any;
  assert.equal((await call(B, 'GET', `/api/enrollments/${q.id}/player`)).status, 200);
  assert.equal((await call(B, 'POST', `/api/enrollments/${q.id}/player/thread`, { stepId: 's1', mode: 'ask', message: 'hi' })).status, 402);
  for (let st = await get(B, `/api/enrollments/${q.id}/player`); st.current.type !== 'choice'; st = await get(B, `/api/enrollments/${q.id}/player`)) {
    assert.equal((await call(B, 'POST', `/api/enrollments/${q.id}/player/next`, {})).status, 200);
  }
  assert.equal((await call(B, 'POST', `/api/enrollments/${q.id}/player/answer`, { answer: 'A' })).status, 200);
  assert.equal((await call(B, 'GET', '/api/courses')).status, 200);
});

test('an admin can raise one user above the limit and reset them to the default', async () => {
  assert.equal((await call(B, 'POST', `/api/admin/users/${B}/tokens`, { allowance: 5000 })).status, 403);
  assert.equal((await call(A, 'POST', `/api/admin/users/${B}/tokens`, { allowance: 'x' })).status, 400);
  assert.equal((await call(A, 'POST', `/api/admin/users/${B}/tokens`, { allowance: 5000 })).status, 200);
  assert.deepEqual((await get(B, '/api/tokens')).allowance, 5000);
  const run = await (await call(B, 'POST', '/api/courses/boiled-eggs/enroll', { passMark: 80 })).json() as any;
  assert.equal((await call(B, 'POST', `/api/enrollments/${run.id}/turn`, { message: 'hi' })).status, 200);
  assert.equal((await call(A, 'POST', `/api/admin/users/${B}/tokens`, { allowance: null })).status, 200);
  assert.deepEqual((await get(B, '/api/tokens')).allowance, 1000);
});

test('admins are never blocked', async () => {
  recordUsage(A, { input: 99999999, output: 0 });
  const run = await (await call(A, 'POST', '/api/courses/boiled-eggs/enroll', { passMark: 80 })).json() as any;
  assert.equal((await call(A, 'POST', `/api/enrollments/${run.id}/turn`, { message: 'hi' })).status, 200);
});
