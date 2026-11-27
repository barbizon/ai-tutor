import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { createServer } from '../src/server.ts';
import { signedIn } from './helpers.ts';
import { signIn } from '../src/users.ts';

process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let server: http.Server;
let base: string;
let other: string;   // cookie of a second learner

before(async () => {
  process.env.AI_TUTOR_FAKE_ENGINE = '1';
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  signedIn(base);
  other = `ai_tutor_user=${signIn('Other', 'other@example.com').id}`;
});
after(() => { server.close(); });

// signedIn() puts the first user's cookie on every call to `base`; calls as the other learner use the same server under "localhost"
const as = (cookie?: string) => cookie ? base.replace('127.0.0.1', 'localhost') : base;
const post = (url: string, body: unknown, cookie?: string) =>
  fetch(as(cookie) + url, { method: 'POST', body: JSON.stringify(body), headers: cookie ? { cookie } : {} });
const json = async (url: string, cookie?: string) => (await fetch(as(cookie) + url, { headers: cookie ? { cookie } : {} })).json() as Promise<any>;
const enroll = async (cookie?: string) =>
  (await (await post('/api/courses/boiled-eggs/enroll', { passMark: 90, engine: 'claude', model: 'sonnet' }, cookie)).json()) as { id: string };
const courseOf = async (cookie?: string) => (await json('/api/courses', cookie)).find((x: any) => x.id === 'boiled-eggs');

test('rating needs a run, is 1-5, and a learner can change it', async () => {
  assert.equal((await post('/api/courses/boiled-eggs/rating', { stars: 4 })).status, 403);
  assert.deepEqual((await courseOf()).rating, { avg: null, count: 0, mine: null });
  const mine = await enroll();
  assert.equal((await post('/api/courses/boiled-eggs/rating', { stars: 6 })).status, 400);
  assert.equal((await post('/api/courses/boiled-eggs/rating', { stars: 4 })).status, 200);
  await enroll(other);
  assert.equal((await post('/api/courses/boiled-eggs/rating', { stars: 5 }, other)).status, 200);
  assert.deepEqual((await courseOf()).rating, { avg: 4.5, count: 2, mine: 4 });
  await post('/api/courses/boiled-eggs/rating', { stars: 2 });
  assert.deepEqual((await courseOf()).rating, { avg: 3.5, count: 2, mine: 2 });
  assert.deepEqual((await json(`/api/enrollments/${mine.id}`)).course.rating, { avg: 3.5, count: 2, mine: 2 });
  assert.equal((await json('/api/courses/boiled-eggs')).rating.count, 2);
  assert.deepEqual((await json('/api/courses/boiled-eggs/insights')).summary.rating, { avg: 3.5, count: 2 });
});

test('a comment is saved and shows in the owner insights', async () => {
  const run = await enroll();
  const r = await post(`/api/enrollments/${run.id}/comments`, { itemId: 'l1', stepId: null, text: '  Too fast here  ' });
  assert.equal(r.status, 200);
  const d = await json('/api/courses/boiled-eggs/insights');
  assert.equal(d.comments.length, 1);
  assert.deepEqual([d.comments[0].itemId, d.comments[0].userName, d.comments[0].text, d.comments[0].stepNumber], ['l1', 'Test User', 'Too fast here', null]);
  assert.equal(d.lessons.find((l: any) => l.itemId === 'l1').comments, 1);
  assert.equal((await fetch(as(other) + '/api/courses/boiled-eggs/insights', { headers: { cookie: other } })).status, 403);
});

test('an empty comment is rejected', async () => {
  const run = await enroll();
  assert.equal((await post(`/api/enrollments/${run.id}/comments`, { itemId: 'l1', stepId: null, text: '   ' })).status, 400);
});

test("a comment on someone else's run is rejected", async () => {
  const run = await enroll();
  assert.equal((await post(`/api/enrollments/${run.id}/comments`, { itemId: 'l1', stepId: null, text: 'hi' }, other)).status, 404);
});
