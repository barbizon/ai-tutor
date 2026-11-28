import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-review-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { createEnrollment, appendAttempt, getProgress, readAttempts } = await import('../src/enrollment.ts');
const { loadCourse } = await import('../src/courses.ts');
const { signIn } = await import('../src/users.ts');

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const ann = signIn('Ann', 'ann@example.com');
const bob = signIn('Bob', 'bob@example.com');
const run = createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'haiku', ann.id);
const step = (stepId: string, answer: string, correct: boolean, at: string) =>
  appendAttempt(run.id, { type: 'step', itemId: 'l1', stepId, answer, correct, at });
step('s4', 'A', false, '2026-01-01T00:00:00Z');
step('s5', '5', false, '2026-01-01T00:01:00Z');

const call = (who: string, method: string, url: string, body?: unknown) =>
  fetch(base + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { cookie: `ai_tutor_user=${who}` } });
const list = async () => ((await (await call(ann.id, 'GET', `/api/enrollments/${run.id}/review`)).json()) as any).items as any[];
const answer = async (stepId: string, a: string) => (await call(ann.id, 'POST', `/api/enrollments/${run.id}/review`, { itemId: 'l1', stepId, answer: a })).json() as Promise<any>;

test('the review list holds the wrong choice and short steps, without their answers', async () => {
  const items = await list();
  assert.deepEqual(items.map((i) => i.stepId), ['s4', 's5']);
  assert.equal(items[0].options.length, 2);
  assert.equal(JSON.stringify(items).includes('"answer"'), false);
  assert.equal(JSON.stringify(items).includes('why'), false);
});

test('only the owner can see or answer the list', async () => {
  assert.equal((await call(bob.id, 'GET', `/api/enrollments/${run.id}/review`)).status, 404);
  assert.equal((await call(bob.id, 'POST', `/api/enrollments/${run.id}/review`, { itemId: 'l1', stepId: 's4', answer: 'B' })).status, 404);
});

test('a wrong answer in review keeps the question; a right one marks it learned and removes it', async () => {
  const wrong = await answer('s4', 'A');
  assert.equal(wrong.correct, false);
  assert.equal(wrong.why, 'Throughput is a rate.');
  assert.equal((await list()).length, 2);
  const right = await answer('s4', 'B');
  assert.equal(right.correct, true);
  assert.equal(right.left, 1);
  assert.deepEqual((await list()).map((i) => i.stepId), ['s5']);
  assert.equal((await answer('s5', 'Nine Hundred')).correct, true);
  assert.deepEqual(await list(), []);
});

test('a question that is not on the list is refused', async () => {
  const res = await call(ann.id, 'POST', `/api/enrollments/${run.id}/review`, { itemId: 'l1', stepId: 's4', answer: 'B' });
  assert.equal(res.status, 404);
});

test('review answers do not touch the attempts, the position or the pass mark', () => {
  assert.equal(readAttempts(run.id).length, 2);
  const p = getProgress(run.id)!;
  assert.equal(p.position, 'l1');
  assert.equal(p.passMark, 80);
});

test('a step answered wrong and then right in the run is not on the list; counts show on the dashboard and run', async () => {
  const run2 = createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'haiku', bob.id);
  appendAttempt(run2.id, { type: 'step', itemId: 'l1', stepId: 's4', answer: 'A', correct: false, at: '2026-01-01T00:00:00Z' });
  appendAttempt(run2.id, { type: 'step', itemId: 'l1', stepId: 's5', answer: '5', correct: false, at: '2026-01-01T00:01:00Z' });
  appendAttempt(run2.id, { type: 'step', itemId: 'l1', stepId: 's5', answer: '900', correct: true, at: '2026-01-01T00:02:00Z' });
  const dash = await (await call(bob.id, 'GET', '/api/dashboard')).json() as any;
  assert.equal(dash.courses[0].reviewCount, 1);
  const detail = await (await call(bob.id, 'GET', `/api/enrollments/${run2.id}`)).json() as any;
  assert.equal(detail.reviewCount, 1);
});
