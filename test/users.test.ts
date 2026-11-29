import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

// own data dir and a copy of the fixture courses: deleting a course moves its folder
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-users-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { createEnrollment, getProgress } = await import('../src/enrollment.ts');
const { createBuild, getBuild, saveBuild } = await import('../src/builds.ts');
const { loadCourse } = await import('../src/courses.ts');
const { courseOwners } = await import('../src/users.ts');
const { makeAuthor } = await import('./helpers.ts');

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

type Who = string | null;
const call = (who: Who, method: string, url: string, body?: unknown) => fetch(base + url, {
  method, body: body === undefined ? undefined : JSON.stringify(body), headers: who ? { cookie: `ai_tutor_user=${who}` } : {},
});
const json = async (who: Who, url: string) => (await call(who, 'GET', url)).json() as Promise<any>;
const login = async (name: string, email: string) => {
  const res = await call(null, 'POST', '/api/session', { name, email });
  const cookie = res.headers.get('set-cookie') ?? '';
  return { res, id: cookie.match(/ai_tutor_user=([^;]*)/)?.[1] ?? '', cookie, body: await res.json() as any };
};
const settings = { passMark: 90, engine: 'claude', model: 'sonnet' };

let A: string, B: string;

test('the first user claims the runs, builds and courses that existed before users', async () => {
  const run = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet');
  const build = createBuild({ kind: 'new', title: 'Old', description: 'd', category: 'c', model: 'sonnet' });
  const a = await login('Alice', 'alice@example.com');
  A = a.id;
  assert.equal(getProgress(run.id)!.userId, A);
  assert.equal(getBuild(build.id)!.userId, A);
  assert.equal(courseOwners()['boiled-eggs'], A);
  assert.equal(courseOwners()['steps-demo'], A);
});

test('sign up sets the cookie and returns the user; the same email signs in and keeps the stored name', async () => {
  const a = await login('Alice Again', '  ALICE@Example.com ');
  const { credits, ...rest } = a.body;
  assert.deepEqual(rest, { id: A, name: 'Alice', email: 'alice@example.com', perms: { learner: true }, canAuthor: true, admin: true, plan: 'Free start', courseLanguage: 'en' });
  assert.equal(credits.team, null);                    // an admin pays from their own wallet
  assert.match(a.cookie, /^ai_tutor_user=\w+; Path=\/; SameSite=Lax; Max-Age=31536000; HttpOnly$/);
  const b = await login('Bob', 'bob@example.com');
  B = b.id;
  assert.deepEqual(b.body.perms, { learner: true });
  makeAuthor(B);        // Bob builds courses in the tests below
  assert.notEqual(B, A);
  assert.equal(b.body.name, 'Bob');
  const session = await json(B, '/api/session');
  const { credits: bobCredits, ...bobRest } = session;
  assert.deepEqual(bobRest, { id: B, name: 'Bob', email: 'bob@example.com', perms: { learner: true, teamLearner: true, teamAuthor: true, teamAdmin: true }, canAuthor: true, plan: 'Free start', courseLanguage: 'en' });
  assert.deepEqual({ ...bobCredits, topUpAt: null }, { balance: 1000, lastAdded: 1000, topUpAt: null, alertPercent: 30, team: 'Authors', canRequest: true, pending: null, perCredit: bobCredits.perCredit });
});

test('an empty name or an email without @ is a 400', async () => {
  assert.equal((await login('  ', 'x@example.com')).res.status, 400);
  assert.equal((await login('X', 'nope')).res.status, 400);
});

test('without a known cookie every API route is 401 no-user; static files stay public', async () => {
  for (const who of [null, 'unknown']) {
    for (const url of ['/api/session', '/api/courses', '/api/dashboard', '/api/builds']) {
      const res = await call(who, 'GET', url);
      assert.equal(res.status, 401, url);
      assert.deepEqual(await res.json(), { error: 'no-user' });
    }
  }
  assert.equal((await call(null, 'GET', '/')).status, 200);
});

test('log off clears the cookie', async () => {
  const res = await call(A, 'DELETE', '/api/session');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie')!, /^ai_tutor_user=; .*Max-Age=0/);
});

test('each user sees only their own runs; the other user gets 404 on the run', async () => {
  const run = await (await call(B, 'POST', '/api/courses/boiled-eggs/enroll', settings)).json() as { id: string; runNumber: number };
  assert.equal(run.runNumber, 1);
  assert.equal((await call(B, 'GET', `/api/enrollments/${run.id}`)).status, 200);
  assert.equal((await call(A, 'GET', `/api/enrollments/${run.id}`)).status, 404);
  assert.equal((await call(A, 'PATCH', `/api/enrollments/${run.id}/settings`, { passMark: 50 })).status, 404);
  assert.equal((await call(A, 'DELETE', `/api/enrollments/${run.id}`)).status, 404);
  assert.equal((await call(A, 'GET', `/api/enrollments/${run.id}/player`)).status, 404);
  const eggs = (who: string) => json(who, '/api/courses').then((l) => l.find((c: any) => c.id === 'boiled-eggs').runs.map((r: any) => r.id));
  assert.deepEqual(await eggs(B), [run.id]);
  assert.equal((await eggs(A)).length, 1);           // only the run A claimed at first sign-up
  assert.ok(!(await eggs(A)).includes(run.id));
  assert.deepEqual((await json(B, '/api/dashboard')).courses.map((c: any) => c.id), [run.id]);
  assert.ok((await json(A, '/api/dashboard')).courses.every((c: any) => c.id !== run.id));
});

test('each user sees only their own builds', async () => {
  const b = await (await call(B, 'POST', '/api/builds', { title: 'Bobs', description: 'd', category: 'c', model: 'sonnet' })).json() as any;
  assert.equal(b.userId, B);
  assert.deepEqual((await json(B, '/api/builds')).map((x: any) => x.id), [b.id]);
  assert.ok((await json(A, '/api/builds')).every((x: any) => x.id !== b.id));
  assert.equal((await call(A, 'GET', `/api/builds/${b.id}`)).status, 404);
  assert.equal((await call(A, 'POST', `/api/builds/${b.id}/stop`)).status, 404);
  assert.equal((await call(A, 'DELETE', `/api/builds/${b.id}`)).status, 404);
  assert.equal((await call(B, 'GET', `/api/builds/${b.id}`)).status, 200);
});

test('everyone sees every course with its owner; only the owner can change it', async () => {
  const forB = await json(B, '/api/courses');
  const forA = await json(A, '/api/courses');
  assert.deepEqual(forB.map((c: any) => c.id), forA.map((c: any) => c.id));
  assert.deepEqual(forB.find((c: any) => c.id === 'steps-demo').owner, { name: 'Alice' });
  assert.equal(forB.find((c: any) => c.id === 'steps-demo').mine, false);
  assert.equal(forA.find((c: any) => c.id === 'steps-demo').mine, true);
  const model = { model: 'sonnet' };
  for (const [url, body] of [
    ['/api/builds/fill-steps', { courseId: 'steps-demo', ...model }],
    ['/api/builds/revise', { courseId: 'steps-demo', itemId: 'l1', ...model }],
  ] as const) {
    const res = await call(B, 'POST', url, body);
    assert.equal(res.status, 403, url);
    assert.deepEqual(await res.json(), { error: 'not-owner' });
  }
  assert.equal((await call(B, 'GET', '/api/courses/steps-demo/insights')).status, 403);
  assert.equal((await call(B, 'DELETE', '/api/courses/steps-demo')).status, 403);
  assert.equal((await call(A, 'GET', '/api/courses/steps-demo/insights')).status, 200);
});

test('insights count the runs of all users', async () => {
  await call(A, 'POST', '/api/courses/boiled-eggs/enroll', settings);
  const d = await json(A, '/api/courses/boiled-eggs/insights');
  assert.equal(d.summary.runs, 3);       // the claimed run + B's + A's new one
});

test('publishing a new course makes its builder the owner', async () => {
  const b = await (await call(B, 'POST', '/api/builds', { title: 'Mine', description: 'd', category: 'c', model: 'sonnet' })).json() as any;
  const draft = path.join(process.env.AI_TUTOR_DATA!, 'builds', b.id, 'draft', b.courseId);
  fs.cpSync(path.join(process.env.AI_TUTOR_COURSES!, 'steps-demo'), draft, { recursive: true });
  const manifest = path.join(draft, 'course.yaml');
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace(/^id: .*$/m, `id: ${b.courseId}`));
  const build = getBuild(b.id)!;
  saveBuild({ ...build, phase: 'review' });
  assert.equal((await call(B, 'POST', `/api/builds/${b.id}/publish`)).status, 200);
  assert.equal(courseOwners()[b.courseId], B);
  assert.equal((await json(A, '/api/courses')).find((c: any) => c.id === b.courseId).owner.name, 'Bob');
});

test('the owner deletes a course: the folder is moved aside and the lists skip it, runs of others included', async () => {
  const run = (await (await call(B, 'POST', '/api/courses/steps-demo/enroll', settings)).json()) as { id: string };
  assert.equal((await call(A, 'DELETE', '/api/courses/steps-demo')).status, 200);
  assert.ok(!fs.existsSync(path.join(process.env.AI_TUTOR_COURSES!, 'steps-demo')));
  const moved = fs.readdirSync(path.join(process.env.AI_TUTOR_DATA!, 'deleted-courses'));
  assert.equal(moved.length, 1);
  assert.match(moved[0], /^steps-demo-/);
  assert.ok(fs.existsSync(path.join(process.env.AI_TUTOR_DATA!, 'deleted-courses', moved[0], 'course.yaml')));
  assert.equal(courseOwners()['steps-demo'], undefined);
  for (const who of [A, B]) assert.ok((await json(who, '/api/courses')).every((c: any) => c.id !== 'steps-demo'));
  const dash = await json(B, '/api/dashboard');            // B's run of the deleted course is skipped, not a crash
  assert.ok(dash.courses.every((c: any) => c.id !== run.id));
  assert.ok(fs.existsSync(path.join(process.env.AI_TUTOR_DATA!, 'enrollments', run.id)));
});
