import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-archive-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { setCourseOwner } = await import('../src/users.ts');
const { makeAuthor } = await import('./helpers.ts');

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const call = (who: string | null, method: string, url: string, body?: unknown) => fetch(base + url, {
  method, body: body === undefined ? undefined : JSON.stringify(body), headers: who ? { cookie: `ai_tutor_user=${who}` } : {},
});
const status = async (who: string | null, method: string, url: string, body?: unknown) => (await call(who, method, url, body)).status;
const courses = async (who: string) => (await (await call(who, 'GET', '/api/courses')).json()) as any[];
const login = async (name: string, email: string) => {
  const res = await call(null, 'POST', '/api/session', { name, email });
  return (res.headers.get('set-cookie') ?? '').match(/ai_tutor_user=([^;]*)/)?.[1] ?? '';
};
const settings = { passMark: 90, engine: 'claude', model: 'sonnet' };

let ADMIN: string, OWNER: string, OTHER: string;
const ID = 'boiled-eggs';

test('archive: the owner or an admin may, others get 403', async () => {
  ADMIN = await login('Ann', 'ann@x.test');
  OWNER = await login('Bob', 'bob@x.test');
  OTHER = await login('Cat', 'cat@x.test');
  makeAuthor(OWNER);
  setCourseOwner(ID, OWNER);
  assert.equal(await status(OTHER, 'POST', `/api/courses/${ID}/archive`), 403);
  assert.equal(await status(OTHER, 'POST', `/api/courses/${ID}/unarchive`), 403);
  assert.equal(await status(OWNER, 'POST', `/api/courses/${ID}/archive`), 200);
  assert.equal(await status(ADMIN, 'POST', `/api/courses/${ID}/unarchive`), 200);
  assert.equal(await status(ADMIN, 'POST', `/api/courses/${ID}/archive`), 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.AI_TUTOR_DATA!, 'archived-courses.json'), 'utf8'))[ID].by.length > 0, true);
});

test('archived: hidden from others, visible to the owner, nobody can start it', async () => {
  assert.equal((await courses(OTHER)).some((c) => c.id === ID), false);
  assert.equal((await courses(OWNER)).find((c) => c.id === ID).archived, true);
  assert.equal(await status(OTHER, 'POST', `/api/courses/${ID}/enroll`, settings), 409);
  assert.equal(await status(OWNER, 'POST', `/api/courses/${ID}/enroll`, settings), 409);
});

test('a run started before archiving keeps working and the course stays in that learner\'s list', async () => {
  await call(OWNER, 'POST', `/api/courses/${ID}/unarchive`);
  const run = (await (await call(OTHER, 'POST', `/api/courses/${ID}/enroll`, settings)).json()) as { id: string };
  await call(OWNER, 'POST', `/api/courses/${ID}/archive`);
  const c = (await courses(OTHER)).find((x) => x.id === ID);
  assert.equal(c.archived, true);
  assert.equal(c.runs.length, 1);
  assert.equal(await status(OTHER, 'GET', `/api/enrollments/${run.id}`), 200);
  assert.equal(await status(OTHER, 'POST', `/api/courses/${ID}/enroll`, settings), 409);
});

test('block: only admins, not yourself, not an admin', async () => {
  const other = (await (await call(ADMIN, 'GET', '/api/admin/users')).json() as any[]).find((u) => u.email === 'cat@x.test');
  assert.equal(await status(OWNER, 'POST', `/api/admin/users/${other.id}/block`, { on: true }), 403);
  assert.equal(await status(ADMIN, 'POST', `/api/admin/users/${ADMIN}/block`, { on: true }), 400);
  const all = { learner: true, teamLearner: true, teamAuthor: true, teamAdmin: true };
  await call(ADMIN, 'POST', `/api/admin/users/${OWNER}/perms`, { perms: all, admin: true });
  const res = await call(ADMIN, 'POST', `/api/admin/users/${OWNER}/block`, { on: true });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as any).error, 'Take their admin permission away first.');
  await call(ADMIN, 'POST', `/api/admin/users/${OWNER}/perms`, { perms: all, admin: false });
});

test('a blocked user gets 403 blocked everywhere but log off; unblock restores', async () => {
  assert.equal(await status(ADMIN, 'POST', `/api/admin/users/${OTHER}/block`, { on: true }), 200);
  const users = (await (await call(ADMIN, 'GET', '/api/admin/users')).json()) as any[];
  assert.equal(users.find((u) => u.id === OTHER).blocked, true);
  const res = await call(OTHER, 'GET', '/api/courses');
  assert.equal(res.status, 403);
  assert.equal(((await res.json()) as any).error, 'blocked');
  assert.equal(await status(OTHER, 'GET', '/api/session'), 403);
  const signIn = await call(null, 'POST', '/api/session', { name: 'Cat', email: 'cat@x.test' });
  assert.equal(signIn.status, 403);
  assert.equal(signIn.headers.get('set-cookie'), null);
  assert.equal(await status(OTHER, 'DELETE', '/api/session'), 200);
  assert.equal(await status(ADMIN, 'POST', `/api/admin/users/${OTHER}/block`, { on: false }), 200);
  assert.equal(await status(OTHER, 'GET', '/api/courses'), 200);
});

test('the main page lists the 2 latest courses without sign-in and leaves archived ones out', async () => {
  const dir = path.join(process.env.AI_TUTOR_COURSES!, ID);
  fs.renameSync(path.join(dir, 'course.yaml'), path.join(dir, 'tmp.yaml'));    // a fresh course.yaml: boiled-eggs is now the newest
  fs.copyFileSync(path.join(dir, 'tmp.yaml'), path.join(dir, 'course.yaml'));
  fs.rmSync(path.join(dir, 'tmp.yaml'));
  const latest = async () => (await (await call(null, 'GET', '/api/latest-courses')).json()) as any[];
  assert.equal(await status(ADMIN, 'POST', `/api/courses/${ID}/unarchive`), 200);
  const shown = await latest();
  assert.equal(shown.length, 2);
  assert.equal(shown[0].id, ID);
  assert.ok(shown.every((c) => typeof c.description === 'string' && c.description.length <= 140));
  assert.equal(await status(ADMIN, 'POST', `/api/courses/${ID}/archive`), 200);
  assert.ok(!(await latest()).some((c) => c.id === ID));
});

test('the main page gets the plans and the free start credits without sign-in', async () => {
  const d = await (await call(null, 'GET', '/api/public-plans')).json() as any;
  assert.equal(d.freeCredits, 30);                       // $0.10 of AI cost × margin 3 × 100
  assert.deepEqual(d.plans.map((p: any) => p.name), ['Starter', 'Plus', 'Pro']);
});
