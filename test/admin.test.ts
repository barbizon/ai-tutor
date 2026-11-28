import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-admin-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { createEnrollment, getProgress } = await import('../src/enrollment.ts');
const { createBuild, getBuild } = await import('../src/builds.ts');
const { loadCourse } = await import('../src/courses.ts');
const { courseOwners, setCourseOwner, listUsers, ensureAdmin, setPerms, deleteUser, UserError } = await import('../src/users.ts');
const { listBusinesses, getBusiness, adminsOf, businessOf, deleteBusiness } = await import('../src/business.ts');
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
const get = async (who: string | null, url: string) => (await call(who, 'GET', url)).json() as Promise<any>;
const login = async (name: string, email: string, inviteCode?: string) => {
  const res = await call(null, 'POST', '/api/session', { name, email, inviteCode });
  return (res.headers.get('set-cookie') ?? '').match(/ai_tutor_user=([^;]*)/)?.[1] ?? '';
};
const status = async (who: string | null, method: string, url: string, body?: unknown) => (await call(who, method, url, body)).status;
const admin = (id: string) => listUsers().find((u) => u.id === id)?.admin === true;

let A: string, B: string, C: string, D: string, code: string;

test('the first user of an install is admin, later ones are not; the session says so', async () => {
  A = await login('Ann', 'ann@x.test');
  B = await login('Bob', 'bob@x.test');
  assert.equal(admin(A), true);
  assert.equal(admin(B), false);
  assert.equal((await get(A, '/api/session')).admin, true);
  assert.equal((await get(B, '/api/session')).admin, undefined);
});

test('ensureAdmin makes the earliest user admin only when there is none', () => {
  ensureAdmin();
  assert.equal(admin(A), true);
  const file = path.join(process.env.AI_TUTOR_DATA!, 'users.json');
  const original = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, JSON.stringify(listUsers().map(({ admin: _, perms: __, ...u }) => u)));
  ensureAdmin();
  assert.equal(admin(A), true);
  assert.equal(admin(B), false);
  fs.writeFileSync(file, original);
});

test('every /api/admin route is 403 not-admin for a plain user', async () => {
  for (const [m, u] of [['GET', '/api/admin/users'], ['GET', '/api/admin/companies'], ['POST', `/api/admin/users/${A}/role`],
    ['POST', `/api/admin/users/${A}/rename`], ['DELETE', `/api/admin/users/${A}`], ['GET', '/api/admin/companies/x/team']]) {
    const res = await call(B, m, u, m === 'GET' ? undefined : {});
    assert.equal(res.status, 403, u);
    assert.deepEqual(await res.json(), { error: 'not-admin' });
  }
});

test('admins can edit any course: canEdit is true for them, mine stays "I own it"', async () => {
  setCourseOwner('boiled-eggs', B);
  makeAuthor(B);        // an author needs a team; it is removed again below
  const forA = (await get(A, '/api/courses')).find((c: any) => c.id === 'boiled-eggs');
  assert.equal(forA.mine, false);
  assert.equal(forA.canEdit, true);
  const forB = (await get(B, '/api/courses')).find((c: any) => c.id === 'boiled-eggs');
  assert.deepEqual([forB.mine, forB.canEdit], [true, true]);
  const other = (await get(B, '/api/courses')).find((c: any) => c.id === 'steps-demo');
  assert.deepEqual([other.mine, other.canEdit], [false, false]);
  assert.equal(await status(A, 'GET', '/api/courses/boiled-eggs/insights'), 200);
  assert.equal(await status(B, 'GET', '/api/courses/steps-demo/insights'), 403);
  assert.equal(await status(A, 'POST', '/api/builds/fill-steps', { courseId: 'boiled-eggs', model: 'sonnet' }) !== 403, true);
  deleteBusiness(businessOf(B)!);
});

test('users list: company, courses created, runs, last active', async () => {
  C = await login('Cy', 'cy@x.test');
  createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet', C);
  const rows = await get(A, '/api/admin/users');
  const cy = rows.find((r: any) => r.id === C);
  assert.deepEqual([cy.name, cy.email, cy.admin, cy.company, cy.coursesCreated, cy.runs], ['Cy', 'cy@x.test', false, null, 0, 1]);
  assert.ok(cy.lastActive);
  assert.equal(rows.find((r: any) => r.id === B).coursesCreated, 1);
  assert.equal(rows.find((r: any) => r.id === B).lastActive, null);
});

test('change admin; the last admin stays', async () => {
  const learner = { learner: true, teamLearner: false, teamAuthor: false, teamAdmin: false };
  assert.equal(await status(A, 'POST', `/api/admin/users/${B}/perms`, { perms: learner, admin: true }), 200);
  assert.equal(admin(B), true);
  assert.equal(await status(A, 'POST', `/api/admin/users/${B}/perms`, { perms: learner, admin: false }), 200);
  assert.equal(admin(B), false);
  assert.equal(await status(A, 'POST', `/api/admin/users/${A}/perms`, { perms: learner, admin: false }), 409);
  assert.equal(admin(A), true);
  assert.throws(() => setPerms(A, { learner: true }, false), UserError);
});

test('rename a user', async () => {
  assert.equal(await status(A, 'POST', `/api/admin/users/${C}/rename`, { name: '  Cyrus ' }), 200);
  assert.equal(listUsers().find((u) => u.id === C)!.name, 'Cyrus');
  assert.equal(await status(A, 'POST', `/api/admin/users/${C}/rename`, { name: '  ' }), 400);
});

test('companies list, team and member views, rename', async () => {
  assert.equal(await status(B, 'POST', '/api/business', { name: 'Acme' }), 200);
  code = (await get(B, '/api/business')).inviteCode;
  D = await login('Di', 'di@x.test', code);
  const [row] = await get(A, '/api/admin/companies');
  assert.deepEqual([row.name, row.members, row.admins, row.inviteCode], ['Acme', 2, ['Bob'], code]);
  assert.ok(row.createdAt);
  const team = await get(A, `/api/admin/companies/${row.id}/team`);
  assert.equal(team.summary.members, 2);
  assert.equal(team.company.name, 'Acme');
  assert.equal((await get(A, `/api/admin/companies/${row.id}/members/${D}`)).member.name, 'Di');
  assert.equal(await status(A, 'GET', `/api/admin/companies/${row.id}/members/${A}`), 404);
  assert.equal(await status(A, 'GET', '/api/admin/companies/nope/team'), 404);
  assert.equal(await status(A, 'POST', `/api/admin/companies/${row.id}/rename`, { name: 'Acme Ltd' }), 200);
  assert.equal(getBusiness(row.id)!.name, 'Acme Ltd');
});

test('deleting a user removes their runs, passes courses and builds to the admin, and moves their company on', async () => {
  const run = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet', B);
  const build = createBuild({ kind: 'new', title: 'T', description: 'd', category: 'c', model: 'sonnet', userId: B });
  assert.equal(await status(A, 'DELETE', `/api/admin/users/${A}`), 400);
  assert.equal(await status(B, 'DELETE', `/api/admin/users/${D}`), 403);
  assert.equal(await status(A, 'DELETE', `/api/admin/users/${B}`), 200);
  assert.equal(getProgress(run.id), null);
  assert.equal(getBuild(build.id)!.userId, A);
  assert.equal(courseOwners()['boiled-eggs'], A);
  assert.ok(!listUsers().some((u) => u.id === B));
  const b = listBusinesses()[0];
  assert.deepEqual([b.members, adminsOf(b)], [[D], [D]]);          // the only Team Admin left: the earliest remaining member takes over
  assert.throws(() => deleteUser(A, D), UserError);              // the last admin cannot be deleted
});

test('deleting the last member removes the company; deleting a company keeps its people', async () => {
  assert.equal(await status(A, 'DELETE', `/api/admin/users/${D}`), 200);
  assert.deepEqual(listBusinesses(), []);
  assert.equal(await status(C, 'POST', '/api/business', { name: 'Zed' }), 200);
  const [row] = await get(A, '/api/admin/companies');
  assert.equal(await status(A, 'DELETE', `/api/admin/companies/${row.id}`), 200);
  assert.deepEqual(listBusinesses(), []);
  assert.ok(listUsers().some((u) => u.id === C));
  assert.equal(await get(C, '/api/business'), null);
});

test('an admin creates a team with its main user; a user already in a team or a missing name is refused', async () => {
  const admin = listUsers().find((u) => u.admin)!.id;
  const lead = await login('Lea Lead', 'lea@x.test');
  const plain = await login('Pat Plain', 'pat@x.test');
  assert.equal(await status(plain, 'POST', '/api/admin/companies', { name: 'Nope', adminId: plain }), 403);
  assert.equal(await status(admin, 'POST', '/api/admin/companies', { name: ' ', adminId: lead }), 400);
  assert.equal(await status(admin, 'POST', '/api/admin/companies', { name: 'Ghosts', adminId: 'nobody' }), 400);
  const teams = await (await call(admin, 'POST', '/api/admin/companies', { name: 'Blue Team', adminId: lead })).json() as any[];
  const blue = teams.find((t) => t.name === 'Blue Team');
  assert.ok(blue && blue.members === 1);
  assert.equal((await get(lead, '/api/business')).role, 'admin');
  assert.equal(await status(admin, 'POST', '/api/admin/companies', { name: 'Again', adminId: lead }), 409);
});
