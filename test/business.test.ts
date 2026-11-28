import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-business-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { createEnrollment, appendAttempt, saveProgress, recordBeat } = await import('../src/enrollment.ts');
const { loadCourse } = await import('../src/courses.ts');
const { setCourseTeam } = await import('../src/users.ts');
const { listBusinesses } = await import('../src/business.ts');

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
  return { res, id: (res.headers.get('set-cookie') ?? '').match(/ai_tutor_user=([^;]*)/)?.[1] ?? '' };
};
const status = async (who: string | null, method: string, url: string, body?: unknown) => (await call(who, method, url, body)).status;

// a graded gate: passing (score >= passMark) or not
function grade(eid: string, gateId: string, total: number, n = 1) {
  const items = [{ name: 'All', max: 100 }];
  appendAttempt(eid, { type: 'rubric', assessmentId: `${gateId}-a${n}`, gateId, kind: 'assessment', scenario: 's', items, at: new Date().toISOString() });
  appendAttempt(eid, { type: 'grade', assessmentId: `${gateId}-a${n}`, feedback: '', at: new Date().toISOString(),
    result: { total, critical: false, items: [{ name: 'All', max: 100, earned: total, deductions: [] }] } });
}

const teamPerms = { perms: { teamLearner: true, teamAuthor: false, teamAdmin: false } };
let admin: string, member: string, member2: string, outsider: string, code: string;

test('anybody can create a company: they become admin and member, the code looks like XXXX-XXXX', async () => {
  admin = (await login('Ada', 'ada@acme.test')).id;
  assert.equal(await get(admin, '/api/business'), null);
  const res = await call(admin, 'POST', '/api/business', { name: ' Acme ' });
  assert.equal(res.status, 200);
  const b = await res.json() as any;
  assert.equal(b.name, 'Acme');
  assert.equal(b.role, 'admin');
  assert.match(b.inviteCode, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.deepEqual(b.assigned, []);
  code = b.inviteCode;
  assert.equal(await status(admin, 'POST', '/api/business', { name: 'Again' }), 409);
});

test('a company needs a name', async () => {
  const x = (await login('Xena', 'xena@other.test')).id;
  assert.equal(await status(x, 'POST', '/api/business', { name: '  ' }), 400);
  assert.equal(await status(x, 'POST', '/api/business', {}), 400);
});

test('joining by code ignores dashes and case; members do not get the code', async () => {
  member = (await login('Max', 'max@acme.test')).id;
  const res = await call(member, 'POST', '/api/business/join', { code: code.replace('-', '').toLowerCase() });
  assert.equal(res.status, 200);
  const b = await res.json() as any;
  assert.deepEqual([b.name, b.role, b.inviteCode], ['Acme', 'member', undefined]);
  assert.equal((await get(member, '/api/business')).role, 'member');
});

test('a bad code is 404 and a user is in one company only', async () => {
  assert.equal(await status(member, 'POST', '/api/business/join', { code: 'ZZZZ-ZZZZ' }), 404);
  const other = (await login('Olga', 'olga@other.test')).id;
  assert.equal(await status(other, 'POST', '/api/business', { name: 'Other' }), 200);
  assert.equal(await status(member, 'POST', '/api/business/join', { code: (await get(other, '/api/business')).inviteCode }), 409);
  assert.equal(await status(admin, 'POST', '/api/business', { name: 'Second' }), 409);
});

test('the Welcome page can join with a code; a bad code does not create the user', async () => {
  const bad = await login('Nina', 'nina@acme.test', 'NOPE-NOPE');
  assert.equal(bad.res.status, 404);
  assert.equal(bad.res.headers.get('set-cookie'), null);
  assert.equal((await login('Nina', 'nina@acme.test')).res.status, 200);          const ok = await login('Omar', 'omar@acme.test', code.toLowerCase());
  assert.equal(ok.res.status, 200);
  member2 = ok.id;
  assert.equal((await get(member2, '/api/business')).name, 'Acme');
});

test('team routes are for admins: members and outsiders get 403', async () => {
  outsider = (await login('Otto', 'otto@nowhere.test')).id;
  const routes: [string, string, unknown?][] = [['GET', '/api/business/team'], ['GET', `/api/business/members/${member}`], ['POST', `/api/business/members/${member}/remove`],
    ['POST', `/api/business/members/${member}/perms`, teamPerms], ['POST', '/api/business/invite/reset'], ['PUT', '/api/business/assigned', { courseIds: [] }]];
  for (const [m, u, b] of routes) {
    assert.equal(await status(member, m, u, b), 403, `member ${m} ${u}`);
    assert.equal(await status(outsider, m, u, b), 403, `outsider ${m} ${u}`);
  }
  assert.equal(await status(null, 'GET', '/api/business/team'), 401);
});

test('only the team\'s own courses can be assigned', async () => {
  assert.equal(await status(admin, 'PUT', '/api/business/assigned', { courseIds: ['nope'] }), 400);
  assert.equal(await status(admin, 'PUT', '/api/business/assigned', { courseIds: 'two-modules' }), 400);
  assert.equal(await status(admin, 'PUT', '/api/business/assigned', { courseIds: ['two-modules'] }), 400);      // public, not the team's
  for (const id of ['two-modules', 'boiled-eggs']) setCourseTeam(id, listBusinesses()[0].id);
  const res = await call(admin, 'PUT', '/api/business/assigned', { courseIds: ['two-modules', 'boiled-eggs', 'two-modules'] });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json() as any).assigned, [{ courseId: 'two-modules', title: 'Two Modules' }, { courseId: 'boiled-eggs', title: 'How to Boil Eggs' }]);
  assert.deepEqual((await get(member, '/api/business')).assigned.map((a: any) => a.courseId), ['two-modules', 'boiled-eggs']);
});

test('team stats come from the members runs: progress, grade, time, assigned status', async () => {
  let team = await get(admin, '/api/business/team');
  const row = (id: string) => team.members.find((m: any) => m.userId === id);
  assert.deepEqual(team.members.map((m: any) => m.role), ['admin', 'member', 'member']);
  assert.deepEqual([row(member).runs, row(member).progress, row(member).averageGrade, row(member).timeOnScreen, row(member).lastActive, row(member).currentLesson], [0, 0, null, 0, null, null]);
  assert.deepEqual(row(member).assigned.map((a: any) => a.status), ['not-started', 'not-started']);

  // two-modules has two gates: one passed (90 of 80) -> 50%
  const two = createEnrollment(loadCourse('two-modules'), 80, 'claude', 'sonnet', member);
  grade(two.id, 'x1', 90);
  recordBeat(two.id, 'x1', null, true, 1_000_000);
  recordBeat(two.id, 'x1', null, false, 1_020_000);
  team = await get(admin, '/api/business/team');
  assert.deepEqual([row(member).runs, row(member).progress, row(member).averageGrade, row(member).timeOnScreen, row(member).coursesInProgress, row(member).coursesCompleted], [1, 50, 90, 20, 1, 0]);
  assert.deepEqual([row(member).currentCourse, row(member).currentLesson], ['Two Modules', 'Lesson X1']);
  const { lastActive, ...course } = row(member).courses[0];
  assert.deepEqual(course, { title: 'Two Modules', icon: '📘', credits: 0, lesson: 'Lesson X1', percent: 50, averageGrade: 90, timeOnScreen: 20 });
  assert.equal(row(member).courses.length, 1);
  assert.ok(lastActive);
  assert.deepEqual(row(member).assigned[0], { courseId: 'two-modules', status: 'in-progress', percent: 50 });
  assert.equal(row(member).assigned[1].status, 'not-started');
  assert.ok(row(member).lastActive);

  // the second gate fails (below the pass mark): grade counts, progress does not
  grade(two.id, 'y2', 60);
  saveProgress({ ...two, position: 'y2' });
  team = await get(admin, '/api/business/team');
  assert.deepEqual([row(member).progress, row(member).averageGrade, row(member).currentLesson], [50, 75, 'Lesson Y2']);

  // finishing the course
  grade(two.id, 'y2', 85, 2);
  saveProgress({ ...two, position: 'completed' });
  team = await get(admin, '/api/business/team');
  assert.deepEqual(row(member).assigned[0], { courseId: 'two-modules', status: 'completed', percent: 100 });
  assert.deepEqual([row(member).coursesInProgress, row(member).coursesCompleted], [0, 1]);

  assert.deepEqual(team.summary, { members: 3, activeThisWeek: 1, averageProgress: 100, averageGrade: 88 });
  assert.equal(await get(admin, '/api/business').then((b) => b.assigned.length), 2);
});

test('the member page lists their runs read-only, with gates, recaps and time', async () => {
  const d = await get(admin, `/api/business/members/${member}`);
  assert.equal(d.member.name, 'Max');
  assert.equal(d.runs.length, 1);
  const r = d.runs[0];
  assert.deepEqual([r.title, r.runNumber, r.percent, r.completed, r.timeOnScreen], ['Two Modules', 1, 100, true, 20]);
  assert.deepEqual(r.gates, [{ itemId: 'x1', title: 'Lesson X1', score: 90 }, { itemId: 'y2', title: 'Lesson Y2', score: 85 }]);
  assert.equal(await status(admin, 'GET', '/api/business/members/nobody'), 404);
  assert.equal(await status(admin, 'DELETE', `/api/business/members/${member}`), 404);
});

test('a member\'s study time lists periods of all their runs with the course title, newest first', async () => {
  const eggs = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet', member);
  const t = Date.UTC(2026, 10, 26, 19, 10);
  recordBeat(eggs.id, 'x', null, true, t);
  recordBeat(eggs.id, 'x', null, false, t + 30_000);
  const d = await get(admin, `/api/business/members/${member}`);
  const periods = d.studyTime.periods;
  assert.deepEqual(periods.map((p: any) => [p.courseId, p.title, p.seconds]), [['boiled-eggs', 'How to Boil Eggs', 30], ['two-modules', 'Two Modules', 20]]);
  assert.ok(periods[0].icon);
  assert.equal(periods[0].start, new Date(t).toISOString());
});

test('make Team Admin, then the new Team Admin can read the team', async () => {
  assert.equal(await status(admin, 'POST', `/api/business/members/${member}/perms`, { perms: { teamLearner: true, teamAuthor: false, teamAdmin: true } }), 200);
  assert.equal((await get(member, '/api/business')).role, 'admin');
  assert.equal(await status(member, 'GET', '/api/business/team'), 200);
});

test('leave: the only admin must hand over first; the last member closes the company', async () => {
  const solo = (await login('Sol', 'sol@solo.test')).id;
  await call(solo, 'POST', '/api/business', { name: 'Solo' });
  const soloCode = (await get(solo, '/api/business')).inviteCode;
  const helper = (await login('Hal', 'hal@solo.test', soloCode)).id;
  const res = await call(solo, 'POST', '/api/business/leave');
  assert.equal(res.status, 409);
  assert.match(((await res.json()) as any).error, /only Team admin/);
  await call(solo, 'POST', `/api/business/members/${helper}/perms`, { perms: { teamLearner: true, teamAuthor: false, teamAdmin: true } });
  assert.equal(await status(solo, 'POST', '/api/business/leave'), 200);
  assert.equal(await get(solo, '/api/business'), null);
  assert.equal(await status(helper, 'POST', '/api/business/leave'), 200);        // last member: the company is deleted
  assert.equal(await status(null, 'POST', '/api/business/join', { code: soloCode }), 401);
  assert.equal(await status(helper, 'POST', '/api/business/join', { code: soloCode }), 404);
  assert.equal(await status(helper, 'POST', '/api/business/leave'), 404);
});

test('an admin cannot remove themselves; removing a member takes them out of the team', async () => {
  assert.equal(await status(admin, 'POST', `/api/business/members/${admin}/remove`), 400);
  assert.equal(await status(admin, 'POST', `/api/business/members/${member2}/remove`), 200);
  assert.equal(await get(member2, '/api/business'), null);
  assert.deepEqual((await get(admin, '/api/business/team')).members.map((m: any) => m.userId), [admin, member]);
  assert.equal(await status(admin, 'GET', `/api/business/members/${member2}`), 404);
});

test('resetting the code stops the old one', async () => {
  const fresh = await (await call(admin, 'POST', '/api/business/invite/reset')).json() as any;
  assert.notEqual(fresh.inviteCode, code);
  assert.equal(await status(member2, 'POST', '/api/business/join', { code }), 404);
  assert.equal(await status(member2, 'POST', '/api/business/join', { code: fresh.inviteCode }), 200);
});

test('admins of another company never see these members', async () => {
  const b = (await login('Bea', 'bea@beta.test')).id;
  await call(b, 'POST', '/api/business', { name: 'Beta' });
  const team = await get(b, '/api/business/team');
  assert.deepEqual(team.members.map((m: any) => m.name), ['Bea']);
  assert.equal(await status(b, 'GET', `/api/business/members/${member}`), 404);
  assert.equal(await status(b, 'POST', `/api/business/members/${member}/remove`), 404);
  assert.equal(await status(b, 'POST', `/api/business/members/${member}/perms`, teamPerms), 404);
  assert.deepEqual((await get(member, '/api/business')).name, 'Acme');
});

test('a user already in a company cannot join another from the Welcome page', async () => {
  const beta = (await get((await login('Bea', 'bea@beta.test')).id, '/api/business')).inviteCode;
  assert.equal((await login('Max', 'max@acme.test', beta)).res.status, 409);
});
