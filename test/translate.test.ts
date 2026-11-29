import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-translate-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { loadCourse } = await import('../src/courses.ts');
const { getBuild, draftFiles } = await import('../src/builds.ts');
const { gift } = await import('../src/credits.ts');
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitForReview(who: string, bid: string) {
  for (let i = 0; i < 200; i++) {
    const d = await get(who, `/api/builds/${bid}`);
    if (d.build.phase === 'review') return d;
    await sleep(25);
  }
  throw new Error(`build ${bid} never reached review`);
}
const translate = (who: string, courseId: string, language: unknown) => call(who, 'POST', '/api/builds/translate', { courseId, language });
const translations = async (who: string, id: string) => ((await get(who, `/api/courses/${id}`)).translations as any[]).map((t) => [t.id, t.language]);
const listed = async (who: string, id: string) => ((await get(who, '/api/courses')) as any[]).find((c) => c.id === id);
const draftDir = (bid: string, id: string) => path.join(process.env.AI_TUTOR_DATA!, 'builds', bid, 'draft', id);

// steps-demo as an upload file under another id
async function upload(who: string, id: string) {
  const file = await (await call(ADMIN, 'GET', '/api/courses/steps-demo/export')).json() as any;
  const body = { ...file, id, files: { ...file.files, 'course.yaml': file.files['course.yaml'].replace('id: steps-demo', `id: ${id}`) } };
  return status(who, 'POST', '/api/courses/upload', body);
}

let ADMIN: string, LEAD: string, AUTHOR: string, MEMBER: string;

test('setup: an Admin, a team with its Team Admin, a Team Author and a team member; the team course is approved', async () => {
  ADMIN = await login('Ann', 'ann@x.test');
  LEAD = await login('Lea', 'lea@x.test');
  assert.equal(await status(ADMIN, 'POST', '/api/admin/companies', { name: 'Acme', adminId: LEAD }), 200);
  const code = (await get(LEAD, '/api/business')).inviteCode;
  AUTHOR = await login('Au', 'au@x.test', code);
  MEMBER = await login('Mo', 'mo@x.test', code);
  gift({ teamId: businessOf(AUTHOR)!.id }, 1000);          // builds are paid by the team wallet
  assert.equal(await status(ADMIN, 'POST', `/api/admin/users/${AUTHOR}/perms`, { perms: { ...NONE, learner: true, teamLearner: true, teamAuthor: true }, admin: false }), 200);
  assert.equal(await status(ADMIN, 'POST', `/api/admin/users/${MEMBER}/perms`, { perms: { ...NONE, learner: true, teamLearner: true }, admin: false }), 200);
  assert.equal(await upload(AUTHOR, 'au-course'), 200);
  assert.equal(await status(LEAD, 'POST', '/api/courses/au-course/approve'), 200);
});

test('who may translate, and into which language', async () => {
  assert.equal((await translate(MEMBER, 'au-course', 'ru')).status, 403);               // not an author
  assert.equal((await translate(LEAD, 'au-course', 'ru')).status, 403);                  // sees it, does not own it
  assert.equal((await translate(AUTHOR, 'nope', 'ru')).status, 404);
  assert.equal((await translate(AUTHOR, 'au-course', 'fr')).status, 400);                // not an app language
  assert.equal((await translate(AUTHOR, 'au-course', 'en')).status, 400);                // its own language
});

test('a translate build: the draft is a copy with the new id, language and translatedFrom; the AI translates it unit by unit', async () => {
  const res = await translate(AUTHOR, 'au-course', 'ru');
  assert.equal(res.status, 200);
  const b = await res.json() as any;
  assert.deepEqual([b.kind, b.courseId, b.sourceCourseId, b.language, b.phase], ['translate', 'au-course-ru', 'au-course', 'ru', 'generating']);
  assert.deepEqual(b.units.map((u: any) => u.id), ['course', 'l1', 'l2']);
  assert.equal((await translate(AUTHOR, 'au-course', 'ru')).status, 409);                // already being made

  const d = await waitForReview(AUTHOR, b.id);
  assert.ok(d.build.units.every((u: any) => u.status === 'done'));
  assert.deepEqual(d.validation, { errors: [], warnings: [] });
  const source = loadCourse('au-course');
  const draft = loadCourse('au-course-ru', path.dirname(draftDir(b.id, 'au-course-ru')));
  assert.deepEqual([draft.id, draft.language, draft.translatedFrom, draft.title], ['au-course-ru', 'ru', 'au-course', `${source.title} [ru]`]);
  const sourceFiles = (fs.readdirSync(source.dir, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(source.dir, f)).isFile()).sort();
  assert.deepEqual(draftFiles(b.id), sourceFiles);
  assert.match(fs.readFileSync(path.join(draftDir(b.id, 'au-course-ru'), 'l1.md'), 'utf8'), /<!-- translated -->/);
  assert.equal(getBuild(b.id)!.sourceCourseId, 'au-course');
  assert.ok(!fs.existsSync(path.join(process.env.AI_TUTOR_COURSES!, 'au-course-ru')));   // nothing live until Publish
  assert.deepEqual([source.language, source.translatedFrom], ['en', undefined]);        // the original is untouched

  // publish: the author owns it, it is in the source's team and waits for approval like any new course
  assert.equal(await status(AUTHOR, 'POST', `/api/builds/${b.id}/publish`), 200);
  const c = await listed(AUTHOR, 'au-course-ru');
  assert.deepEqual([c.language, c.mine, c.team.name, c.approval.status, c.canApprove], ['ru', true, 'Acme', 'pending', false]);
  assert.equal((await translate(AUTHOR, 'au-course', 'ru')).status, 400);               // one translation per language
});

test('"Also in" groups an original with its translations and shows only courses the viewer may see', async () => {
  // waiting for approval: the author sees the link, a teammate does not
  assert.deepEqual(await translations(AUTHOR, 'au-course'), [['au-course-ru', 'ru']]);
  assert.deepEqual(await translations(MEMBER, 'au-course'), []);
  assert.equal(await status(LEAD, 'POST', '/api/courses/au-course-ru/approve'), 200);
  assert.deepEqual(await translations(MEMBER, 'au-course'), [['au-course-ru', 'ru']]);
  assert.deepEqual(await translations(MEMBER, 'au-course-ru'), [['au-course', 'en']]);
  assert.deepEqual((await listed(MEMBER, 'au-course')).translations.map((t: any) => t.id), ['au-course-ru']);   // start page data
  assert.deepEqual((await get(MEMBER, '/api/courses/au-course')).translations[0], { id: 'au-course-ru', language: 'ru', title: `${loadCourse('au-course').title} [ru]` });

  // a translation of a translation joins the group; the original's language is not offered again
  assert.equal((await translate(AUTHOR, 'au-course-ru', 'en')).status, 400);
  const b = await (await translate(AUTHOR, 'au-course-ru', 'he')).json() as any;
  assert.equal(b.courseId, 'au-course-ru-he');
  await waitForReview(AUTHOR, b.id);
  assert.equal(await status(AUTHOR, 'POST', `/api/builds/${b.id}/publish`), 200);
  assert.equal(await status(LEAD, 'POST', '/api/courses/au-course-ru-he/approve'), 200);
  // the group is every linked version, however many steps away
  assert.deepEqual(await translations(MEMBER, 'au-course'), [['au-course-ru', 'ru'], ['au-course-ru-he', 'he']]);
  assert.deepEqual(await translations(MEMBER, 'au-course-ru'), [['au-course', 'en'], ['au-course-ru-he', 'he']]);
  assert.deepEqual(await translations(MEMBER, 'au-course-ru-he'), [['au-course', 'en'], ['au-course-ru', 'ru']]);
  assert.equal((await translate(AUTHOR, 'au-course', 'he')).status, 400);                // he exists in its group
  assert.equal((await translate(AUTHOR, 'au-course-ru', 'he')).status, 400);            // he exists in its group

  // an archived translation drops out of the list
  assert.equal(await status(AUTHOR, 'POST', '/api/courses/au-course-ru-he/archive'), 200);
  assert.deepEqual(await translations(MEMBER, 'au-course-ru'), [['au-course', 'en']]);
});

test('an Admin translating a public course: the translation is public and approved at once', async () => {
  const b = await (await translate(ADMIN, 'steps-demo', 'he')).json() as any;
  await waitForReview(ADMIN, b.id);
  assert.equal(await status(ADMIN, 'POST', `/api/builds/${b.id}/publish`), 200);
  const c = await listed(ADMIN, 'steps-demo-he');
  assert.deepEqual([c.team, c.approval, c.mine], [null, undefined, true]);
  const stranger = await login('Stan', 'stan@x.test');
  assert.deepEqual(await translations(stranger, 'steps-demo'), [['steps-demo-he', 'he']]);
  assert.deepEqual(await translations(stranger, 'steps-demo-he'), [['steps-demo', 'en']]);
  assert.deepEqual(await translations(stranger, 'two-modules'), []);
});

test('the group follows "translated from" links any number of steps, both ways', async () => {
  const { translationGroup } = await import('../src/translations.ts');
  const c = (id: string, translatedFrom?: string) => ({ id, translatedFrom } as any);
  const all = [c('en'), c('en-ru', 'en'), c('en-ru-he', 'en-ru'), c('other')];
  assert.deepEqual(translationGroup(all, all[0]).map((x) => x.id), ['en-ru', 'en-ru-he']);
  assert.deepEqual(translationGroup(all, all[2]).map((x) => x.id), ['en', 'en-ru']);
});
