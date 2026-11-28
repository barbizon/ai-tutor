import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-limits-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { signIn, setRole, setCourseOwner } = await import('../src/users.ts');
const { getSettings, saveSettings } = await import('../src/settings.ts');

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
const settings = (patch: object) => saveSettings({ ...getSettings(), learnerCourseLimit: null, authorCourseLimit: null, authorCreateLimit: null, ...patch });
const enroll = (who: string, course: string) => call(who, 'POST', `/api/courses/${course}/enroll`, { passMark: 80 });
const build = { title: 'T', description: 'd', category: 'c' };

const admin = signIn('Admin', 'admin@x.test').id;       // owns boiled-eggs and steps-demo
const learner = signIn('Lea', 'lea@x.test').id;
const author = signIn('Au', 'au@x.test').id;
setRole(author, 'author');

test('a learner over the learning limit gets 409; a restart is allowed and a binned run frees a slot', async () => {
  settings({ learnerCourseLimit: 1 });
  const first = await (await enroll(learner, 'boiled-eggs')).json() as any;
  assert.ok(first.id);
  const res = await enroll(learner, 'steps-demo');
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: 'course-limit', limit: 1, other: false });
  assert.equal((await enroll(learner, 'boiled-eggs')).status, 200);         // start over of a counted course
  await call(learner, 'POST', `/api/enrollments/${first.id}/bin`);
  const runs = ((await (await call(learner, 'GET', '/api/courses')).json()) as any[]).find((c) => c.id === 'boiled-eggs').runs as any[];
  for (const r of runs.filter((x) => !x.binnedAt)) await call(learner, 'POST', `/api/enrollments/${r.id}/bin`);
  assert.equal((await enroll(learner, 'steps-demo')).status, 200);          // the slot is free again
});

test('a per-user limit beats the default, and admins have none', async () => {
  settings({ learnerCourseLimit: 0 });
  const lea = await call(admin, 'POST', `/api/admin/users/${learner}/limits`, { courseLimit: 5, createLimit: null });
  assert.equal(lea.status, 200);
  assert.equal((await enroll(learner, 'boiled-eggs')).status, 200);
  await call(admin, 'POST', `/api/admin/users/${learner}/limits`, { courseLimit: null, createLimit: null });
  assert.equal((await enroll(learner, 'two-modules')).status, 409);        // default 0 again: only courses already taken are allowed
  assert.equal((await enroll(learner, 'boiled-eggs')).status, 200);
  settings({ learnerCourseLimit: 0 });
  assert.equal((await enroll(admin, 'boiled-eggs')).status, 200);
  assert.equal((await call(admin, 'POST', `/api/admin/users/${learner}/limits`, { courseLimit: -1, createLimit: null })).status, 400);
});

test('an author has their own learning limit, own courses never count, the learner setting does not apply', async () => {
  setCourseOwner('steps-demo', author);
  settings({ authorCourseLimit: 0, learnerCourseLimit: 5 });
  assert.equal((await enroll(author, 'steps-demo')).status, 200);           // their own course
  const res = await enroll(author, 'boiled-eggs');                          // someone else's
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: 'course-limit', limit: 0, other: true });
  settings({ authorCourseLimit: 1, learnerCourseLimit: 0 });
  assert.equal((await enroll(author, 'boiled-eggs')).status, 200);
});

test('an author over the create limit gets 403 on a new build and a new upload, but fill-steps and re-upload of their own course work', async () => {
  settings({ authorCreateLimit: 1 });                                       // the author already owns steps-demo
  const res = await call(author, 'POST', '/api/builds', build);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'create-limit', limit: 1, other: false });
  const file = await (await call(author, 'GET', '/api/courses/steps-demo/export')).json() as any;
  const other = { ...file, id: 'copy', files: { ...file.files, 'course.yaml': file.files['course.yaml'].replace('id: steps-demo', 'id: copy') } };
  assert.equal((await call(author, 'POST', '/api/courses/upload', other)).status, 403);
  assert.equal((await call(author, 'POST', '/api/courses/upload', file)).status, 200);               // replacing their own
  assert.notEqual((await call(author, 'POST', '/api/builds/fill-steps', { courseId: 'steps-demo' })).status, 403);
  settings({ authorCreateLimit: 2 });
  assert.equal((await call(author, 'POST', '/api/builds', build)).status, 200);                      // one slot left, now used by an unpublished build
  assert.equal((await call(author, 'POST', '/api/builds', build)).status, 403);
  await call(admin, 'POST', `/api/admin/users/${author}/limits`, { courseLimit: null, createLimit: 3 });
  assert.equal((await call(author, 'POST', '/api/builds', build)).status, 200);                      // the user's own limit beats the default
  assert.equal((await call(admin, 'POST', '/api/builds', build)).status, 200);                       // admins have none
});

test('the settings PUT checks the limits; empty means no limit', async () => {
  const s = { ...getSettings() };
  assert.equal((await call(admin, 'PUT', '/api/admin/settings', { ...s, learnerCourseLimit: 3, authorCourseLimit: 0, authorCreateLimit: null })).status, 200);
  assert.deepEqual([getSettings().learnerCourseLimit, getSettings().authorCourseLimit, getSettings().authorCreateLimit], [3, 0, null]);
  assert.equal((await call(admin, 'PUT', '/api/admin/settings', { ...s, learnerCourseLimit: -2 })).status, 400);
  assert.equal((await call(admin, 'PUT', '/api/admin/settings', { ...s, authorCreateLimit: 1.5 })).status, 400);
});
