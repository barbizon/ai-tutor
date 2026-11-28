import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-perms-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer, latestCourses } = await import('../src/server.ts');
const { listUsers, courseTeams, setCourseTeam, setPerms, UserError } = await import('../src/users.ts');
const { listBusinesses, businessOf } = await import('../src/business.ts');
const { getSettings, saveSettings } = await import('../src/settings.ts');
const { gift } = await import('../src/credits.ts');

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const call = (who: string | null, method: string, url: string, body?: unknown) =>
  fetch(base + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: who ? { cookie: `ai_tutor_user=${who}` } : {} });
const get = async (who: string, url: string) => (await call(who, 'GET', url)).json() as Promise<any>;
const status = async (who: string, method: string, url: string, body?: unknown) => (await call(who, method, url, body)).status;
const login = async (name: string, email: string, inviteCode?: string) => {
  const res = await call(null, 'POST', '/api/session', { name, email, inviteCode });
  return (res.headers.get('set-cookie') ?? '').match(/ai_tutor_user=([^;]*)/)?.[1] ?? '';
};
const userOf = (id: string) => listUsers().find((u) => u.id === id)!;
const permsOf = (id: string) => Object.keys(userOf(id).perms).sort();
const catalog = async (who: string) => ((await get(who, '/api/courses')) as any[]).filter((c) => c.visible).map((c) => c.id).sort();
const enroll = (who: string, id: string) => call(who, 'POST', `/api/courses/${id}/enroll`, { passMark: 80 });
const NONE = { learner: false, teamLearner: false, teamAuthor: false, teamAdmin: false };
const setUser = (admin: string, id: string, perms: Partial<typeof NONE>, isAdmin = false) =>
  status(admin, 'POST', `/api/admin/users/${id}/perms`, { perms: { ...NONE, ...perms }, admin: isAdmin });
const build = { title: 'T', description: 'd', category: 'c' };

const PUBLIC = ['boiled-eggs', 'deep-demo', 'steps-demo', 'two-modules'];
let built = '';
let A: string, lead: string, pub: string, teamOnly: string, both: string, author: string, outsider: string;

// a copy of steps-demo as an upload file under another id
async function fileAs(who: string, id: string) {
  const file = await (await call(A, 'GET', '/api/courses/steps-demo/export')).json() as any;
  return { ...file, id, files: { ...file.files, 'course.yaml': file.files['course.yaml'].replace('id: steps-demo', `id: ${id}`) } };
}

test('a new sign-in is a learner; the first user is the platform admin', async () => {
  A = await login('Ann', 'ann@x.test');
  pub = await login('Pub', 'pub@x.test');
  assert.equal(userOf(A).admin, true);
  assert.deepEqual(permsOf(pub), ['learner']);
  assert.equal(userOf(pub).admin, undefined);
  const s = await get(pub, '/api/session');
  assert.deepEqual([s.perms, s.canAuthor, s.admin], [{ learner: true }, false, undefined]);
});

test('a team created by the platform admin: its main user gets Team Admin, Team Learner and Team Author', async () => {
  lead = await login('Lea Lead', 'lea@x.test');
  assert.equal(await status(A, 'POST', '/api/admin/companies', { name: 'Acme', adminId: lead }), 200);
  assert.deepEqual(permsOf(lead), ['learner', 'teamAdmin', 'teamAuthor', 'teamLearner']);
  assert.equal((await get(lead, '/api/session')).canAuthor, true);
});

test('joining by invite code adds Team Learner only', async () => {
  const code = (await get(lead, '/api/business')).inviteCode;
  teamOnly = await login('Tia', 'tia@x.test', code);
  both = await login('Bo', 'bo@x.test', code);
  author = await login('Au', 'au@x.test', code);
  assert.deepEqual(permsOf(both), ['learner', 'teamLearner']);
  // a team learner only, a team author only
  assert.equal(await setUser(A, teamOnly, { teamLearner: true }), 200);
  assert.equal(await setUser(A, author, { teamAuthor: true }), 200);
  outsider = await login('Otto', 'otto@x.test');
});

test('a Team Author\'s new upload and new build are tagged with their team; an admin\'s are public', async () => {
  const up = await call(author, 'POST', '/api/courses/upload', await fileAs(author, 'acme-upload'));
  assert.equal(up.status, 200);
  const teamId = businessOf(lead)!.id;
  gift({ teamId }, 100);        // a team has no credits until it is given some, and the author's builds are paid by it
  assert.equal(courseTeams()['acme-upload'], teamId);
  assert.equal(await status(A, 'POST', '/api/courses/upload', await fileAs(A, 'public-upload')), 200);
  assert.equal(courseTeams()['public-upload'], undefined);

  const b = await (await call(author, 'POST', '/api/builds', build)).json() as any;
  await (await call(author, 'POST', `/api/builds/${b.id}/turn`, { message: 'OUTLINE please' })).text();
  assert.equal(await status(author, 'POST', `/api/builds/${b.id}/approve`), 200);
  for (let i = 0; i < 200 && (await get(author, `/api/builds/${b.id}`)).build.phase !== 'review'; i++) await new Promise((r) => setTimeout(r, 25));
  const published = await (await call(author, 'POST', `/api/builds/${b.id}/publish`)).json() as any;
  built = published.courseId;
  assert.equal(courseTeams()[built], teamId);
  for (const id of ['acme-upload', built]) assert.equal(await status(lead, 'POST', `/api/courses/${id}/approve`), 200);       // a team author's courses wait for their Team Admin
});

test('visibility: Learner sees public, Team Learner the team\'s, both both, Team Author their own, Admin all', async () => {
  const team = ['acme-upload', built];
  const publicIds = [...PUBLIC, 'public-upload'].sort();
  assert.deepEqual(await catalog(pub), publicIds);
  assert.deepEqual(await catalog(teamOnly), [...team].sort());
  assert.deepEqual(await catalog(both), [...publicIds, ...team].sort());
  assert.deepEqual(await catalog(author), [...team].sort());            // the author owns both team courses
  assert.deepEqual(await catalog(outsider), publicIds);
  assert.deepEqual(await catalog(A), [...publicIds, ...team].sort());
  // the lead owns none of them but is a Team Learner: the team's courses show, with the Team chip data
  const row = ((await get(lead, '/api/courses')) as any[]).find((c) => c.id === 'acme-upload');
  assert.deepEqual([row.team.name, row.visible], ['Acme', true]);
});

test('a Team Author sees only their own, not a teammate\'s', async () => {
  const other = await login('Ola', 'ola@x.test', (await get(lead, '/api/business')).inviteCode);
  assert.equal(await setUser(A, other, { teamAuthor: true }), 200);
  assert.equal(await status(other, 'POST', '/api/courses/upload', await fileAs(other, 'ola-course')), 200);
  assert.equal(await status(lead, 'POST', '/api/courses/ola-course/approve'), 200);
  assert.deepEqual(await catalog(other), ['ola-course']);
  assert.equal(await status(other, 'GET', '/api/courses/acme-upload'), 404);
  assert.equal(await status(other, 'GET', '/api/courses/boiled-eggs'), 404);
});

test('a hidden course is a 404 on its page, enroll and progress upload', async () => {
  for (const [who, id] of [[pub, 'acme-upload'], [teamOnly, 'boiled-eggs'], [outsider, 'acme-upload']] as const) {
    assert.equal(await status(who, 'GET', `/api/courses/${id}`), 404, `${who} ${id}`);
    assert.equal(await status(who, 'POST', `/api/courses/${id}/enroll`, { passMark: 80 }), 404);
    assert.equal(await status(who, 'POST', `/api/courses/${id}/progress`, {}), 404);
  }
  assert.equal(await status(pub, 'GET', '/api/courses/nope'), 404);
  assert.equal(await status(both, 'GET', '/api/courses/acme-upload'), 200);
  assert.equal((await enroll(both, 'acme-upload')).status, 200);
  assert.equal((await enroll(teamOnly, 'acme-upload')).status, 200);
  assert.equal((await enroll(pub, 'two-modules')).status, 200);
});

test('a run of a course that is hidden now still opens, restarts and lists', async () => {
  const run = await (await enroll(pub, 'boiled-eggs')).json() as any;
  setCourseTeam('boiled-eggs', businessOf(lead)!.id);
  try {
    assert.equal(await status(pub, 'GET', `/api/enrollments/${run.id}`), 200);
    assert.equal(await status(pub, 'GET', '/api/courses/boiled-eggs'), 200);
    const row = ((await get(pub, '/api/courses')) as any[]).find((c) => c.id === 'boiled-eggs');
    assert.deepEqual([row.visible, row.runs.length], [false, 1]);
    assert.equal((await enroll(pub, 'boiled-eggs')).status, 200);                    // start over
    assert.equal(await status(outsider, 'GET', '/api/courses/boiled-eggs'), 404);    // no run, no course
  } finally { setCourseTeam('boiled-eggs', null); }
});

test('manage: a Team Author manages only their own course, an Admin every one; hidden stays 404, visible-not-own 403', async () => {
  assert.equal(await status(author, 'GET', '/api/courses/acme-upload/insights'), 200);
  assert.equal(await status(author, 'POST', '/api/courses/acme-upload/archive'), 200);
  assert.equal(await status(author, 'POST', '/api/courses/acme-upload/unarchive'), 200);
  assert.equal(await status(lead, 'POST', '/api/courses/acme-upload/archive'), 403);          // sees it, does not own it
  assert.equal(await status(lead, 'GET', '/api/courses/acme-upload/export'), 403);
  assert.equal(await status(pub, 'POST', '/api/courses/acme-upload/archive'), 404);           // cannot see it
  assert.equal(await status(author, 'POST', '/api/courses/steps-demo/archive'), 404);         // Team Author sees no public course
  assert.equal(await status(both, 'POST', '/api/courses/steps-demo/archive'), 403);
  assert.equal(await status(A, 'GET', '/api/courses/acme-upload/export'), 200);
  assert.equal(((await get(A, '/api/courses')) as any[]).find((c) => c.id === 'acme-upload').canEdit, true);
});

test('the builder and course upload need Team Author or Admin', async () => {
  for (const who of [pub, teamOnly, both]) {
    assert.equal(await status(who, 'POST', '/api/builds', build), 403);
    assert.equal(await status(who, 'POST', '/api/courses/upload', {}), 403);
  }
});

test('Team Admin grants team permissions inside their own team only, and the team keeps a Team Admin', async () => {
  const tp = (teamLearner: boolean, teamAuthor: boolean, teamAdmin: boolean) => ({ perms: { teamLearner, teamAuthor, teamAdmin } });
  assert.equal(await status(lead, 'POST', `/api/business/members/${both}/perms`, tp(true, true, false)), 200);
  assert.deepEqual(permsOf(both), ['learner', 'teamAuthor', 'teamLearner']);
  assert.equal(await status(lead, 'POST', `/api/business/members/${both}/perms`, tp(true, false, false)), 200);
  assert.equal(userOf(both).perms.learner, true);                                            // the platform Learner is not theirs to change
  assert.equal(await status(lead, 'POST', `/api/business/members/${outsider}/perms`, tp(true, false, false)), 404);
  assert.equal(await status(lead, 'POST', `/api/business/members/${both}/perms`, { perms: { teamLearner: true } }), 400);
  assert.equal(await status(both, 'POST', `/api/business/members/${both}/perms`, tp(true, true, true)), 403);   // not a Team Admin
  // the only Team Admin cannot lose it, not from the Team Admin nor from the platform Admin
  assert.equal(await status(lead, 'POST', `/api/business/members/${lead}/perms`, tp(true, true, false)), 409);
  assert.equal(await setUser(A, lead, { learner: true, teamLearner: true, teamAuthor: true }), 409);
  assert.throws(() => setPerms(lead, { learner: true }, false), UserError);
  assert.equal(await status(lead, 'POST', `/api/business/members/${both}/perms`, tp(true, false, true)), 200);
  assert.equal(await status(lead, 'POST', `/api/business/members/${lead}/perms`, tp(true, true, false)), 200);   // another Team Admin exists now
  assert.equal(await status(lead, 'GET', '/api/business/team'), 403);
  assert.equal(await status(both, 'GET', '/api/business/team'), 200);
  assert.equal(await status(both, 'POST', `/api/business/members/${lead}/perms`, tp(true, true, true)), 200);
});

test('the platform admin grants anything, drops team perms of a user without a team, and keeps one Admin', async () => {
  assert.equal(await setUser(A, outsider, { learner: true, teamAuthor: true }), 200);
  assert.deepEqual(permsOf(outsider), ['learner']);                                           // no team: team perms do not stick
  assert.equal(await setUser(A, outsider, { learner: true }, true), 200);
  assert.equal(userOf(outsider).admin, true);
  assert.equal(await setUser(A, A, { learner: true }, false), 200);                          // another admin exists
  assert.equal(await setUser(outsider, outsider, { learner: true }, false), 409);            // the last one
  assert.equal(await setUser(A, A, { learner: true }, true), 403);                            // no longer an admin: refused
  assert.equal(await status(outsider, 'POST', `/api/admin/users/${A}/perms`, { perms: { ...NONE, learner: true }, admin: true }), 200);
  assert.equal(await status(outsider, 'POST', `/api/admin/users/${A}/perms`, { perms: { learner: true }, admin: true }), 400);
  assert.equal(await status(pub, 'POST', `/api/admin/users/${A}/perms`, { perms: NONE, admin: false }), 403);
  assert.equal(await setUser(A, outsider, { learner: true }, false), 200);
});

test('assignment: a Team Admin assigns only the team\'s courses', async () => {
  assert.equal(await status(both, 'PUT', '/api/business/assigned', { courseIds: ['two-modules'] }), 400);
  assert.equal(await status(both, 'PUT', '/api/business/assigned', { courseIds: ['acme-upload', built] }), 200);
  // a member who cannot see an assigned course does not get it in their list
  assert.deepEqual((await get(teamOnly, '/api/business')).assigned.map((c: any) => c.courseId), ['acme-upload', built]);
  assert.equal(await setUser(A, teamOnly, { learner: true, teamLearner: false }), 200);
  assert.deepEqual((await get(teamOnly, '/api/business')).assigned.map((c: any) => c.courseId), ['acme-upload']);     // only the one they already have a run of
});

test('limits: a learner counts every course not their own; a Team Author\'s create limit counts their own courses', async () => {
  saveSettings({ ...getSettings(), learnerCourseLimit: 1, authorCreateLimit: 1 });
  const res = await enroll(both, 'steps-demo');                                      // acme-upload (a team course) already counts
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: 'course-limit', limit: 1 });
  assert.equal((await enroll(both, 'acme-upload')).status, 200);                      // a course already taken is always allowed
  const over = await call(author, 'POST', '/api/builds', build);
  assert.equal(over.status, 403);
  assert.deepEqual(await over.json(), { error: 'create-limit', limit: 1 });
  assert.equal((await call(A, 'POST', '/api/builds', build)).status, 200);            // admins have none
  saveSettings({ ...getSettings(), learnerCourseLimit: null, authorCreateLimit: null });
});

test('the main page lists public courses only', async () => {
  const ids = latestCourses(50).map((c) => c.id);
  assert.ok(ids.includes('public-upload') && ids.includes('two-modules'));
  assert.ok(!ids.includes('acme-upload') && !ids.includes('ola-course'));
  const res = await call(null, 'GET', '/api/latest-courses');
  assert.ok(((await res.json()) as any[]).every((c) => !courseTeams()[c.id]));
});

test('leaving or being removed clears team permissions', async () => {
  const code = (await get(both, '/api/business')).inviteCode;
  const x = await login('Xi', 'xi@x.test', code);
  assert.equal(await status(both, 'POST', `/api/business/members/${x}/perms`, { perms: { teamLearner: true, teamAuthor: true, teamAdmin: false } }), 200);
  assert.equal(await status(both, 'POST', `/api/business/members/${x}/remove`), 200);
  assert.deepEqual(permsOf(x), ['learner']);
  const y = await login('Yo', 'yo@x.test', code);
  assert.equal(await status(y, 'POST', '/api/business/leave'), 200);
  assert.deepEqual(permsOf(y), ['learner']);
  assert.equal((await get(y, '/api/session')).canAuthor, false);
});

test('deleting a team makes its courses public and clears its members\' team permissions', async () => {
  const [team] = listBusinesses();
  assert.ok(Object.values(courseTeams()).includes(team.id));
  assert.equal(await status(outsider, 'DELETE', `/api/admin/companies/${team.id}`), 403);
  assert.equal(await status(A, 'DELETE', `/api/admin/companies/${team.id}`), 200);
  assert.deepEqual(courseTeams(), {});
  for (const id of [both, author, lead]) assert.equal(Object.keys(userOf(id).perms).some((p) => p !== 'learner'), false);
  assert.ok((await catalog(pub)).includes('acme-upload'));                                  // the team's courses stay, now public
  assert.equal(userOf(author).perms.learner, undefined);                                    // the author was never a Learner
});

test('migration: role, admin and business admins become permissions on read', async () => {
  const dir = process.env.AI_TUTOR_DATA!;
  const user = (id: string, extra: object) => ({ id, name: id, email: `${id}@old.test`, createdAt: '2026-01-01T00:00:00Z', ...extra });
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify([
    user('owner', { admin: true }), user('boss', { role: 'admin' }), user('lead', { role: 'author' }), user('writer', { role: 'author' }),
    user('soloauthor', { role: 'author' }), user('member', { role: 'learner' }), user('plain', {})]));
  fs.writeFileSync(path.join(dir, 'businesses.json'), JSON.stringify([
    { id: 'b1', name: 'Old Co', inviteCode: 'ABCDEFGH', admins: ['lead'], members: ['lead', 'writer', 'member'], assigned: [], joined: {}, createdAt: '2026-01-01T00:00:00Z' }]));
  fs.writeFileSync(path.join(dir, 'course-owners.json'), JSON.stringify({ 'boiled-eggs': 'writer', 'steps-demo': 'soloauthor', 'two-modules': 'owner' }));
  fs.rmSync(path.join(dir, 'course-teams.json'), { force: true });
  const view = (id: string) => ({ admin: userOf(id).admin === true, perms: permsOf(id) });
  assert.deepEqual(view('owner'), { admin: true, perms: ['learner'] });
  assert.deepEqual(view('boss'), { admin: true, perms: ['learner'] });
  assert.deepEqual(view('lead'), { admin: false, perms: ['learner', 'teamAdmin', 'teamLearner'] });
  assert.deepEqual(view('writer'), { admin: false, perms: ['learner', 'teamAuthor', 'teamLearner'] });
  assert.deepEqual(view('soloauthor'), { admin: false, perms: ['learner'] });          // owns a course but has no team: nothing extra
  assert.deepEqual(view('member'), { admin: false, perms: ['learner', 'teamLearner'] });
  assert.deepEqual(view('plain'), { admin: false, perms: ['learner'] });
  assert.ok(!('role' in userOf('boss')));
  // the owner keeps seeing every course; old courses have no team, so they are public
  const all = fs.readdirSync(process.env.AI_TUTOR_COURSES!).sort();
  assert.deepEqual(await catalog('owner'), all);
  assert.deepEqual(await catalog('plain'), all);
  assert.equal(await status('writer', 'POST', '/api/courses/boiled-eggs/archive'), 200);
  assert.equal(await status('writer', 'POST', '/api/courses/boiled-eggs/unarchive'), 200);
  // any save writes the permissions back and drops the old fields
  setPerms('plain', { learner: true }, false);
  const stored = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8')) as any[];
  assert.ok(stored.every((u) => u.perms && !('role' in u)));
  assert.deepEqual(stored.map((u) => [u.id, u.admin === true]).filter(([, a]) => a).map(([id]) => id), ['owner', 'boss']);
});
