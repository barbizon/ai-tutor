import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-approvals-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer, latestCourses } = await import('../src/server.ts');
const { setCourseTeam } = await import('../src/users.ts');
const { businessOf } = await import('../src/business.ts');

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
const get = async (who: string, url: string) => (await call(who, 'GET', url)).json() as Promise<any>;
const status = async (who: string, method: string, url: string, body?: unknown) => (await call(who, method, url, body)).status;
const login = async (name: string, email: string, inviteCode?: string) => {
  const res = await fetch(base + '/api/session', { method: 'POST', body: JSON.stringify({ name, email, inviteCode }) });
  return (res.headers.get('set-cookie') ?? '').match(/ai_tutor_user=([^;]*)/)?.[1] ?? '';
};
const NONE = { learner: false, teamLearner: false, teamAuthor: false, teamAdmin: false };
const grant = (admin: string, id: string, perms: Partial<typeof NONE>) =>
  status(admin, 'POST', `/api/admin/users/${id}/perms`, { perms: { ...NONE, ...perms }, admin: false });
const ids = async (who: string) => ((await get(who, '/api/courses')) as any[]).filter((c) => c.visible).map((c) => c.id);
const entry = (id: string) => JSON.parse(fs.readFileSync(path.join(process.env.AI_TUTOR_DATA!, 'course-approvals.json'), 'utf8'))[id];

// steps-demo as an upload file under another id
async function fileAs(id: string) {
  const file = await (await call(ADMIN, 'GET', '/api/courses/steps-demo/export')).json() as any;
  return { ...file, id, files: { ...file.files, 'course.yaml': file.files['course.yaml'].replace('id: steps-demo', `id: ${id}`) } };
}
const upload = (who: string, id: string) => fileAs(id).then((f) => status(who, 'POST', '/api/courses/upload', f));

let ADMIN: string, LEAD: string, LEAD_B: string, AUTHOR: string, MEMBER: string, LEARNER: string;

test('setup: an Admin, two teams with their Team Admins, a Team Author, a team member and a plain learner', async () => {
  ADMIN = await login('Ann', 'ann@x.test');
  LEAD = await login('Lea', 'lea@x.test');
  LEAD_B = await login('Bea', 'bea@x.test');
  LEARNER = await login('Lena', 'lena@x.test');
  assert.equal(await status(ADMIN, 'POST', '/api/admin/companies', { name: 'Acme', adminId: LEAD }), 200);
  assert.equal(await status(ADMIN, 'POST', '/api/admin/companies', { name: 'Beta', adminId: LEAD_B }), 200);
  const code = (await get(LEAD, '/api/business')).inviteCode;
  AUTHOR = await login('Au', 'au@x.test', code);
  MEMBER = await login('Mo', 'mo@x.test', code);
  assert.equal(await grant(ADMIN, AUTHOR, { learner: true, teamLearner: true, teamAuthor: true }), 200);
});

test('a team author\'s course waits: hidden from a learner, a teammate and the catalog, open to the author', async () => {
  assert.equal(await upload(AUTHOR, 'au-course'), 200);
  assert.equal(entry('au-course').status, 'pending');
  assert.ok((await ids(AUTHOR)).includes('au-course'));
  const mine = ((await get(AUTHOR, '/api/courses')) as any[]).find((c) => c.id === 'au-course');
  assert.deepEqual([mine.approval.status, mine.canApprove], ['pending', false]);
  for (const who of [LEARNER, MEMBER, LEAD_B]) {
    assert.equal((await ids(who)).includes('au-course'), false);
    assert.equal(await status(who, 'GET', '/api/courses/au-course'), 404);
    assert.equal(await status(who, 'POST', '/api/courses/au-course/enroll', { passMark: 80 }), 404);
  }
  assert.equal(await status(AUTHOR, 'POST', '/api/courses/au-course/enroll', { passMark: 80 }), 200);        // the author can test it
  assert.equal(latestCourses(50).some((c) => c.id === 'au-course'), false);
});

test('an Admin\'s upload and a Team Admin\'s upload for their own team are approved at once', async () => {
  assert.equal(await upload(ADMIN, 'admin-course'), 200);
  assert.equal(entry('admin-course'), undefined);
  assert.equal(await upload(LEAD, 'lead-course'), 200);
  assert.equal(entry('lead-course'), undefined);
  assert.ok((await ids(MEMBER)).includes('lead-course'));
  assert.ok((await ids(LEARNER)).includes('admin-course'));
  assert.ok(latestCourses(50).some((c) => c.id === 'admin-course'));
});

test('who approves a team course: its Team Admin and the Admin, not another team\'s admin, not the author', async () => {
  assert.equal(await status(LEAD_B, 'POST', '/api/courses/au-course/approve'), 404);       // cannot even see it
  assert.equal(await status(AUTHOR, 'POST', '/api/courses/au-course/approve'), 403);
  assert.equal(await status(LEARNER, 'POST', '/api/courses/au-course/approve'), 404);
  assert.deepEqual((await get(LEAD, '/api/courses') as any[]).find((c) => c.id === 'au-course').canApprove, true);
  assert.deepEqual((await get(LEAD, '/api/business/course-approvals')).map((r: any) => [r.courseId, r.author, r.team.name]), [['au-course', 'Au', 'Acme']]);
  assert.deepEqual(await get(LEAD_B, '/api/business/course-approvals'), []);
  assert.equal(await status(MEMBER, 'GET', '/api/business/course-approvals'), 403);
  assert.equal(await status(LEAD, 'GET', '/api/admin/course-approvals'), 403);
  assert.deepEqual((await get(ADMIN, '/api/admin/course-approvals')).map((r: any) => r.courseId), ['au-course']);
  assert.equal(await status(LEAD, 'POST', '/api/courses/au-course/approve'), 200);
  assert.equal(entry('au-course'), undefined);
  assert.ok((await ids(MEMBER)).includes('au-course'));
  assert.equal(await status(ADMIN, 'POST', '/api/courses/au-course/approve'), 409);       // nothing waits any more
});

test('a public course by a non-admin author: a Team Admin cannot approve it, the Admin can', async () => {
  assert.equal(await upload(AUTHOR, 'pub-course'), 200);
  setCourseTeam('pub-course', null);          // e.g. its team was deleted: the course is public
  assert.equal((await ids(LEARNER)).includes('pub-course'), false);
  assert.equal(latestCourses(50).some((c) => c.id === 'pub-course'), false);
  assert.equal(await status(LEAD, 'POST', '/api/courses/pub-course/approve'), 404);
  assert.deepEqual(await get(LEAD, '/api/business/course-approvals'), []);
  assert.deepEqual((await get(ADMIN, '/api/admin/course-approvals')).map((r: any) => r.title.length > 0 && r.team), [null]);
  assert.equal(await status(ADMIN, 'POST', '/api/courses/pub-course/approve'), 200);
  assert.ok((await ids(LEARNER)).includes('pub-course'));
  assert.ok(latestCourses(50).some((c) => c.id === 'pub-course'));
});

test('reject with a reason: still hidden, the author sees why, a new upload puts it back to pending', async () => {
  assert.equal(await upload(AUTHOR, 'au-two'), 200);
  assert.equal(await status(LEAD, 'POST', '/api/courses/au-two/reject', { reason: 'Needs a clearer intro' }), 200);
  assert.deepEqual(entry('au-two').reason, 'Needs a clearer intro');
  assert.equal((await ids(MEMBER)).includes('au-two'), false);
  assert.deepEqual((await get(ADMIN, '/api/admin/course-approvals')), []);          // rejected ones leave the list
  const row = ((await get(AUTHOR, '/api/courses')) as any[]).find((c) => c.id === 'au-two');
  assert.deepEqual(row.approval, { status: 'rejected', reason: 'Needs a clearer intro' });
  assert.equal(await upload(AUTHOR, 'au-two'), 200);          // an improved version
  assert.equal(entry('au-two').status, 'pending');
  assert.equal(entry('au-two').reason, undefined);
  assert.equal(await status(ADMIN, 'POST', '/api/courses/au-two/reject'), 200);          // the reason is optional
  assert.equal(entry('au-two').reason, undefined);
});

test('updating an approved course stays approved', async () => {
  assert.equal(await upload(AUTHOR, 'au-course'), 200);          // replaces the approved course of the same id
  assert.equal(entry('au-course'), undefined);
  assert.ok((await ids(MEMBER)).includes('au-course'));
  assert.equal(businessOf(AUTHOR)?.name, 'Acme');
});
