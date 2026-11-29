import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

// a temp COPY of the fixture courses: deleting a course never touches the fixtures or the real courses/
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-forever-'));
const DATA = path.join(tmp, 'data');
const COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_DATA = DATA;
process.env.AI_TUTOR_COURSES = COURSES;
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), COURSES, { recursive: true });
const ID = 'boiled-eggs';
// a translation of the course, to show it stays
fs.cpSync(path.join(COURSES, ID), path.join(COURSES, `${ID}-ru`), { recursive: true });
const ruYaml = path.join(COURSES, `${ID}-ru`, 'course.yaml');
fs.writeFileSync(ruYaml, fs.readFileSync(ruYaml, 'utf8').replace(`id: ${ID}`, `id: ${ID}-ru\ntranslatedFrom: ${ID}`));

const { createServer } = await import('../src/server.ts');
const { setCourseOwner, setCourseTeam, setArchived } = await import('../src/users.ts');
const { createEnrollment, getProgress, saveProgress } = await import('../src/enrollment.ts');
const { loadCourse } = await import('../src/courses.ts');
const { markPending } = await import('../src/approvals.ts');
const { saveEstimate } = await import('../src/estimates.ts');
const { setRating, addComment, ratingOf, commentsOf } = await import('../src/feedback.ts');
const { createBuild, getBuild, buildDir } = await import('../src/builds.ts');
const { listBusinesses, setAssigned } = await import('../src/business.ts');
const { readHistory } = await import('../src/credits.ts');
const { makeAuthor } = await import('./helpers.ts');

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const call = (who: string, method: string, url: string) => fetch(base + url, { method, headers: { cookie: `ai_tutor_user=${who}` } });
const login = async (name: string, email: string) => {
  const res = await fetch(base + '/api/session', { method: 'POST', body: JSON.stringify({ name, email }) });
  return (res.headers.get('set-cookie') ?? '').match(/ai_tutor_user=([^;]*)/)?.[1] ?? '';
};
const readData = (name: string) => JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8'));

let ADMIN: string, OWNER: string, OTHER: string, LEARNER: string;
const runs: Record<string, string> = {};
const DAY = 86400_000;

test('setup: an admin, an owner, a stranger and a learner with runs of the course', async () => {
  ADMIN = await login('Ann', 'ann@x.test');
  OWNER = await login('Bob', 'bob@x.test');
  OTHER = await login('Cat', 'cat@x.test');
  LEARNER = await login('Dan', 'dan@x.test');
  makeAuthor(OWNER);
  setCourseOwner(ID, OWNER);
  const course = loadCourse(ID);
  const old = new Date(Date.now() - 5 * DAY).toISOString();
  // a finished run, an unfinished one and a binned unfinished one (the second learner's)
  const done = createEnrollment(course, 80, 'claude', 'sonnet', LEARNER);
  saveProgress({ ...done, position: 'completed', lastActivityAt: old });
  runs.done = done.id;
  const live = createEnrollment(course, 80, 'claude', 'sonnet', LEARNER);
  runs.live = live.id;
  const binned = createEnrollment(course, 80, 'claude', 'sonnet', OTHER);
  saveProgress({ ...binned, binnedAt: old, lastActivityAt: new Date(Date.now() - 20 * DAY).toISOString() });
  runs.binned = binned.id;
  const dir = path.join(DATA, 'enrollments', done.id);
  fs.writeFileSync(path.join(dir, 'attempts.jsonl'), JSON.stringify({ type: 'rubric', assessmentId: 'g-a1', gateId: 'g', kind: 'assessment', scenario: 's', items: [], at: old }) + '\n');
});

test('delete-check: the facts of an archived course; 409 when it is not archived', async () => {
  assert.equal((await call(OWNER, 'GET', `/api/courses/${ID}/delete-check`)).status, 409);
  assert.equal((await call(OWNER, 'DELETE', `/api/courses/${ID}/forever`)).status, 409);
  assert.ok(fs.existsSync(path.join(COURSES, ID)));
  setArchived(ID, true, OWNER);
  const res = await call(OWNER, 'GET', `/api/courses/${ID}/delete-check`);
  assert.equal(res.status, 200);
  const check = (await res.json()) as any;
  assert.equal(check.unfinished, 2);                 // the live run and the binned one
  assert.equal(check.total, 3);
  assert.equal(check.translations, 1);
  assert.equal(check.lastOpenedAt, getProgress(runs.live)!.lastActivityAt);
  assert.equal(check.daysAgo, 0);
});

test('a person who cannot manage the course gets 403 or 404 and nothing is deleted', async () => {
  const stranger = await login('Eve', 'eve@x.test');
  assert.equal((await call(stranger, 'GET', `/api/courses/${ID}/delete-check`)).status, 403);
  assert.equal((await call(stranger, 'DELETE', `/api/courses/${ID}/forever`)).status, 403);
  assert.equal((await call(OWNER, 'DELETE', '/api/courses/no-such-course/forever')).status, 404);
  assert.equal((await call(LEARNER, 'GET', `/api/courses/${ID}/delete-check`)).status, 403);    // has a run, so sees it, but may not manage it
  assert.equal((await call(LEARNER, 'DELETE', `/api/courses/${ID}/forever`)).status, 403);
  assert.ok(fs.existsSync(path.join(COURSES, ID)));
});

test('delete forever erases the course and everything that hangs on it, and keeps the money records', async () => {
  setCourseTeam(ID, listBusinesses()[0].id);
  markPending(ID);
  saveEstimate(ID);
  setRating(ID, LEARNER, 5);
  addComment(ID, LEARNER, loadCourse(ID).items[0].id, null, 'nice');
  setAssigned(listBusinesses()[0], [ID]);
  const build = createBuild({ kind: 'new', title: 'Eggs', description: 'd', category: 'c', model: 'sonnet', courseId: ID, userId: OWNER });
  fs.mkdirSync(path.join(buildDir(build.id), 'draft', ID), { recursive: true });
  const copy = path.join(DATA, 'deleted-courses', `${ID}-2026-01-01T10-00-00-000Z`);
  const lookalike = path.join(DATA, 'deleted-courses', `${ID}-ru-2026-01-01T10-00-00-000Z`);       // another course's copy
  fs.mkdirSync(copy, { recursive: true });
  fs.mkdirSync(lookalike, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'usage.jsonl'), JSON.stringify({ userId: LEARNER, courseId: ID, credits: 3 }) + '\n');
  fs.writeFileSync(path.join(DATA, 'wallet-history.jsonl'), JSON.stringify({ key: 'u', at: 'x', delta: -3, kind: 'use', courseId: ID }) + '\n');
  const usage = fs.readFileSync(path.join(DATA, 'usage.jsonl'), 'utf8');
  const history = readHistory();

  assert.equal((await call(ADMIN, 'DELETE', `/api/courses/${ID}/forever`)).status, 200);

  assert.equal(fs.existsSync(path.join(COURSES, ID)), false);
  assert.ok(fs.existsSync(path.join(COURSES, `${ID}-ru`)), 'the translation stays');
  assert.equal(fs.existsSync(copy), false);
  assert.ok(fs.existsSync(lookalike));
  for (const f of ['course-owners.json', 'course-teams.json', 'course-approvals.json', 'course-estimates.json', 'archived-courses.json', 'ratings.json']) {
    assert.equal(ID in readData(f), false, f);
  }
  assert.equal(ratingOf(ID, LEARNER).count, 0);
  assert.equal(commentsOf(ID).length, 0);
  assert.equal(listBusinesses()[0].assigned.includes(ID), false);
  assert.equal(getBuild(build.id), null);
  assert.equal(fs.readFileSync(path.join(DATA, 'usage.jsonl'), 'utf8'), usage);
  assert.deepEqual(readHistory(), history);
});

test('runs are marked courseRemoved and My courses shows them as removed; binned ones stay hidden', async () => {
  const p = getProgress(runs.live)!;
  assert.equal(p.courseRemoved?.title, 'How to Boil Eggs');
  assert.ok(p.courseRemoved?.icon && p.courseRemoved.color && p.courseRemoved.at);
  const dash = (await (await call(LEARNER, 'GET', '/api/dashboard')).json()) as any;
  assert.equal(dash.courses.length, 0);
  assert.deepEqual(dash.removed.map((r: any) => r.id).sort(), [runs.done, runs.live].sort());
  const r = dash.removed.find((x: any) => x.id === runs.done);
  assert.deepEqual(Object.keys(r).filter((k) => ['title', 'icon', 'color', 'at', 'grades'].includes(k)).sort(), ['at', 'color', 'grades', 'icon', 'title']);
  assert.equal(((await (await call(OTHER, 'GET', '/api/dashboard')).json()) as any).removed.length, 0);
  assert.equal((await call(LEARNER, 'GET', '/api/courses')).status, 200);
});

test('opening a removed run: the page says it was removed, the other routes answer 410, never 500', async () => {
  const id = runs.live;
  const page = await call(LEARNER, 'GET', `/api/enrollments/${id}`);
  assert.equal(page.status, 200);
  assert.ok(((await page.json()) as any).removed.title);
  for (const [method, url] of [['GET', `/player`], ['GET', `/items/x`], ['GET', `/review`], ['GET', `/certificate`], ['POST', `/turn`], ['POST', `/comments`], ['POST', `/active`], ['PATCH', `/settings`]]) {
    assert.equal((await call(LEARNER, method, `/api/enrollments/${id}${url}`)).status, 410, url);
  }
  assert.equal((await call(LEARNER, 'GET', `/api/enrollments/${id}/export`)).status, 200);
  assert.equal((await call(LEARNER, 'GET', `/api/enrollments/${id}/study-time`)).status, 200);
  assert.equal((await call(LEARNER, 'POST', `/api/enrollments/${id}/bin`)).status, 200);
  assert.equal((await call(LEARNER, 'POST', `/api/enrollments/${id}/restore`)).status, 200);
  // lists that read every run keep working
  assert.equal((await call(ADMIN, 'GET', '/api/admin/users')).status, 200);
  assert.equal((await call(LEARNER, 'POST', `/api/enrollments/${id}/bin`)).status, 200);
  const dash = (await (await call(LEARNER, 'GET', '/api/dashboard')).json()) as any;
  assert.deepEqual(dash.removed.map((r: any) => r.id), [runs.done]);
});
