import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

// own data dir and a copy of the fixture courses: two of them get a language
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-language-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });
const setLanguage = (id: string, language: string) => {
  const file = path.join(process.env.AI_TUTOR_COURSES!, id, 'course.yaml');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^id:.*$/m, (id) => `${id}\nlanguage: ${language}`));
};
setLanguage('deep-demo', 'ru');
setLanguage('two-modules', 'he');

const { createServer, latestCourses } = await import('../src/server.ts');
const { loadCourse } = await import('../src/courses.ts');
const { validateCourse } = await import('../src/validate.ts');
const { getUser } = await import('../src/users.ts');
const { buildSystemPrompt } = await import('../src/prompt.ts');
const { createEnrollment } = await import('../src/enrollment.ts');

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const call = (who: string | null, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => fetch(base + url, {
  method, body: body === undefined ? undefined : JSON.stringify(body), headers: { ...(who ? { cookie: `ai_tutor_user=${who}` } : {}), ...headers },
});
const get = async (who: string | null, url: string, headers?: Record<string, string>) => (await call(who, 'GET', url, undefined, headers)).json() as Promise<any>;
const login = async (name: string, email: string, inviteCode?: string, headers?: Record<string, string>) => {
  const res = await call(null, 'POST', '/api/session', { name, email, inviteCode }, headers);
  return { id: (res.headers.get('set-cookie') ?? '').match(/ai_tutor_user=([^;]*)/)?.[1] ?? '', body: await res.json() as any };
};

test('a course without a language is English; an unknown language is rejected', () => {
  assert.equal(loadCourse('boiled-eggs').language, 'en');
  assert.equal(loadCourse('deep-demo').language, 'ru');
  const bad = path.join(tmp, 'bad');
  fs.cpSync(path.join(process.env.AI_TUTOR_COURSES!, 'boiled-eggs'), path.join(bad, 'boiled-eggs'), { recursive: true });
  const file = path.join(bad, 'boiled-eggs', 'course.yaml');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^id:.*$/m, (id) => `${id}\nlanguage: fr`));
  assert.deepEqual(validateCourse('boiled-eggs', bad).errors, ['loader: invalid language in boiled-eggs']);
});

test('the API exposes the course language', async () => {
  const admin = (await login('Ada', 'ada@example.com')).id;
  const list = await get(admin, '/api/courses');
  assert.deepEqual(list.filter((c: any) => ['boiled-eggs', 'deep-demo', 'two-modules'].includes(c.id)).map((c: any) => [c.id, c.language]).sort(),
    [['boiled-eggs', 'en'], ['deep-demo', 'ru'], ['two-modules', 'he']]);
  assert.equal((await get(admin, '/api/courses/deep-demo')).language, 'ru');
});

test('a new build without a language gets the author\'s course language', async () => {
  const admin = (await login('Ada', 'ada@example.com')).id;
  const build = (language?: string) => call(admin, 'POST', '/api/builds', { title: 'T', description: 'd', category: 'c', model: 'sonnet', ...(language ? { language } : {}) }).then((r) => r.json()) as Promise<any>;
  assert.equal((await build()).language, 'en');
  await call(admin, 'POST', '/api/profile/language', { language: 'ru' });
  assert.equal((await build()).language, 'ru');
  assert.equal((await build('he')).language, 'he');
  await call(admin, 'POST', '/api/profile/language', { language: 'en' });
});

test('latest courses: the browser language, English when there is none in it', () => {
  assert.ok(latestCourses(10).every((c) => c.language === 'en'));
  assert.deepEqual(latestCourses(10, 'ru').map((c) => c.id), ['deep-demo']);
  assert.deepEqual(latestCourses(10, 'he').map((c) => c.language), ['he']);
  assert.ok(latestCourses(10, 'de').every((c) => c.language === 'en'));
});

test('a user without a team gets the browser language on the first read and keeps it', async () => {
  assert.equal((await login('Rita', 'rita@example.com')).body.courseLanguage, 'en');          // no browser language: English
  const w = (await login('Wolf', 'wolf@example.com', undefined, { 'accept-language': 'ru-RU,ru;q=0.9' })).id;
  assert.equal(getUser(w)!.courseLanguage, 'ru');
  assert.equal((await get(w, '/api/session', { 'accept-language': 'he' })).courseLanguage, 'ru');       // saved, not read again
  assert.equal((await call(w, 'POST', '/api/profile/language', { language: 'fr' })).status, 400);
  assert.equal((await call(w, 'POST', '/api/profile/language', { language: 'he' })).status, 200);
  assert.equal((await get(w, '/api/session')).courseLanguage, 'he');
});

test('a team defaults to English; only a Team admin changes it; members follow it until they pick their own', async () => {
  const boss = (await login('Boss', 'boss@acme.test')).id;
  const team = await (await call(boss, 'POST', '/api/business', { name: 'Acme' })).json() as any;
  assert.equal(team.language, 'en');
  const set = (who: string, language: string) => call(who, 'POST', '/api/business/language', { language });
  assert.equal((await set(boss, 'fr')).status, 400);
  assert.equal(((await (await set(boss, 'ru')).json()) as any).language, 'ru');
  const joined = await login('Joe', 'joe@acme.test', team.inviteCode);
  assert.equal(joined.body.courseLanguage, 'ru');       // none of his own yet: the team's
  assert.equal((await set(joined.id, 'he')).status, 403);
  assert.equal((await get(boss, '/api/business')).language, 'ru');
  await set(boss, 'he');
  assert.equal((await get(joined.id, '/api/session')).courseLanguage, 'ru');      // saved on the first read
});

test('the tutor prompt names the course language', () => {
  const ru = loadCourse('deep-demo');
  assert.match(buildSystemPrompt(ru, createEnrollment(ru, 80, 'claude', 'sonnet')), /^Course language: Russian$/m);
  const en = loadCourse('boiled-eggs');
  assert.match(buildSystemPrompt(en, createEnrollment(en, 80, 'claude', 'sonnet')), /^Course language: English$/m);
});
