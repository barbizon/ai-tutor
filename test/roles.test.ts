import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-roles-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { listUsers, setRole, setCourseOwner, UserError } = await import('../src/users.ts');

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const call = (who: string, method: string, url: string, body?: unknown) =>
  fetch(base + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { cookie: `ai_tutor_user=${who}` } });
const login = async (name: string, email: string) => {
  const res = await fetch(base + '/api/session', { method: 'POST', body: JSON.stringify({ name, email }) });
  return (res.headers.get('set-cookie') ?? '').match(/ai_tutor_user=([^;]*)/)?.[1] ?? '';
};
const status = async (who: string, method: string, url: string, body?: unknown) => (await call(who, method, url, body)).status;
const roleOf = (id: string) => listUsers().find((u) => u.id === id)!.role;
const build = { title: 'T', description: 'd', category: 'c', model: 'sonnet' };

let A: string, L: string, W: string;

test('the first user is admin, the next ones are learners; the session says so', async () => {
  A = await login('Ann', 'ann@x.test');
  L = await login('Lea', 'lea@x.test');
  W = await login('Wes', 'wes@x.test');
  assert.deepEqual([roleOf(A), roleOf(L)], ['admin', 'learner']);
  assert.equal(((await (await call(A, 'GET', '/api/session')).json()) as any).role, 'admin');
  assert.equal(((await (await call(L, 'GET', '/api/session')).json()) as any).role, 'learner');
});

test('old users are read as admin, author (owns a course) or learner, and the role is written on the next save', () => {
  const file = path.join(process.env.AI_TUTOR_DATA!, 'users.json');
  const original = fs.readFileSync(file, 'utf8');
  const old = listUsers().map(({ role: _, ...u }) => u);
  fs.writeFileSync(file, JSON.stringify(old.map((u) => u.id === A ? { ...u, admin: true } : u)));
  setCourseOwner('boiled-eggs', W);
  assert.deepEqual([A, L, W].map(roleOf), ['admin', 'learner', 'author']);
  setRole(L, 'learner');        // any save writes the roles back and drops the old field
  const stored = JSON.parse(fs.readFileSync(file, 'utf8')) as any[];
  assert.deepEqual(stored.map((u) => [u.role, 'admin' in u]), [['admin', false], ['learner', false], ['author', false]]);
  fs.writeFileSync(file, original);
});

test('a learner gets 403 not-author on the builder and on course upload', async () => {
  for (const [m, u, b] of [['POST', '/api/builds', build], ['GET', '/api/builds', undefined], ['POST', '/api/courses/upload', {}]] as const) {
    const res = await call(L, m, u, b);
    assert.equal(res.status, 403, u);
    assert.deepEqual(await res.json(), { error: 'not-author' });
  }
});

test('an author builds, but cannot archive a course of someone else', async () => {
  assert.equal(await status(A, 'POST', `/api/admin/users/${L}/role`, { role: 'author' }), 200);
  assert.equal(await status(L, 'POST', '/api/builds', build), 200);
  assert.equal(await status(L, 'POST', '/api/courses/steps-demo/archive'), 403);
  assert.equal(((await (await call(L, 'GET', '/api/courses')).json()) as any[]).find((c) => c.id === 'steps-demo').canEdit, false);
});

test('only admins change groups; the value is checked; the last admin cannot demote themselves', async () => {
  assert.equal(await status(L, 'POST', `/api/admin/users/${W}/role`, { role: 'admin' }), 403);
  assert.equal(await status(A, 'POST', `/api/admin/users/${W}/role`, { role: 'boss' }), 400);
  assert.equal(await status(A, 'POST', `/api/admin/users/${W}/role`, { role: 'admin' }), 200);
  assert.equal(roleOf(W), 'admin');
  assert.equal(await status(A, 'POST', `/api/admin/users/${A}/role`, { role: 'learner' }), 200);   // another admin exists
  assert.equal(await status(W, 'POST', `/api/admin/users/${W}/role`, { role: 'learner' }), 409);
  assert.throws(() => setRole(W, 'author'), UserError);
  assert.equal(roleOf(W), 'admin');
});
