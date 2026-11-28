import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-spend-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer, latestCourses } = await import('../src/server.ts');
const { signIn, getUser } = await import('../src/users.ts');
const { getSettings, saveSettings } = await import('../src/settings.ts');
const { recordUsage } = await import('../src/usage.ts');
const { readHistory, gift, creditsJson } = await import('../src/credits.ts');
const { createEnrollment, getProgress, saveProgress } = await import('../src/enrollment.ts');
const { loadCourse } = await import('../src/courses.ts');
const { runTurn } = await import('../src/session.ts');
const { createThread, runThreadTurn } = await import('../src/threads.ts');
const { creditsByCourse, creditsByUser } = await import('../src/spend.ts');
const { createBusiness, getBusiness, joinBusiness } = await import('../src/business.ts');
const { teamJson } = await import('../src/team.ts');
const { structureEstimate, saveEstimate, ensureEstimates, estimateOf } = await import('../src/estimates.ts');

let server: http.Server;
let base: string;
const admin = signIn('Ann', 'ann@x.test').id;      // the first user is admin and owns every course
const bob = signIn('Bob', 'bob@x.test').id;
const cat = signIn('Cat', 'cat@x.test').id;

// markup 0 and simple prices: a tutor reply (haiku, 5,000 written) = 50 credits, a graded answer (sonnet) = 100
const rates = (haiku: number) => ({ haiku: { input: 0, written: haiku, cached: 0, output: 0 }, sonnet: { input: 0, written: 200, cached: 0, output: 0 }, opus: { input: 0, written: 0, cached: 0, output: 0 } });
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  saveSettings({ ...getSettings(), markupPercent: 0, tutorModel: 'haiku', gradingModel: 'sonnet', builderModel: 'haiku', rates: rates(100) });
});
after(() => { server.close(); });

const call = (who: string | null, url: string, method = 'GET', body?: unknown) =>
  fetch(base + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: who ? { cookie: `ai_tutor_user=${who}` } : {} });
const get = async (who: string | null, url: string) => (await call(who, url)).json() as Promise<any>;
const noop = () => {};
const dataFile = (name: string) => path.join(process.env.AI_TUTOR_DATA!, name);
const usageLines = () => fs.readFileSync(dataFile('usage.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const estimatesFile = () => JSON.parse(fs.readFileSync(dataFile('course-estimates.json'), 'utf8'));
const TURN = { input: 0, written: 5000, cached: 5000, output: 1000 };

test('every charge says which course, run, lesson and kind: tutor turn, thread ask, grade, build, admin too', async () => {
  // the fake engine uses 10 new input tokens a turn: price them so every turn costs 10 credits
  saveSettings({ ...getSettings(), rates: { ...rates(100), haiku: { input: 10000, written: 100, cached: 0, output: 0 }, sonnet: { input: 10000, written: 200, cached: 0, output: 0 } } });
  const p = createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'old', bob);
  await runTurn(p.id, 'hello', noop);
  const ask = createThread(p.id, { itemId: 'l1', stepId: 's6', mode: 'ask' });
  await runThreadTurn(p.id, ask.id, 'why?', null, noop);
  const grade = createThread(p.id, { itemId: 'l1', stepId: 's6', mode: 'grade' });
  await runThreadTurn(p.id, grade.id, 'my work', null, noop);
  const lines = usageLines().filter((l) => l.userId === bob);
  assert.deepEqual(lines.map((l) => [l.kind, l.courseId, l.enrollmentId, l.itemId]),
    [['tutor', 'steps-demo', p.id, 'l1'], ['thread-ask', 'steps-demo', p.id, 'l1'], ['grade', 'steps-demo', p.id, 'l1']]);
  // the wallet line says the same
  const hist = readHistory().filter((h) => h.kind === 'use' && h.userId === bob);
  assert.deepEqual(hist.map((h) => [h.spend, h.courseId, h.enrollmentId, h.itemId]), lines.map((l) => [l.kind, l.courseId, l.enrollmentId, l.itemId]));

  // an admin is charged and recorded the same way
  const a = createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'old', admin);
  await runTurn(a.id, 'hi', noop);
  assert.deepEqual(usageLines().filter((l) => l.userId === admin).map((l) => [l.kind, l.courseId, l.enrollmentId]), [['tutor', 'steps-demo', a.id]]);

  gift({ userId: admin }, 100);
  // a build: the interview turn belongs to the course being built
  const b = await (await call(admin, '/api/builds', 'POST', { title: 'Gardening 101', description: 'd', category: 'c' })).json() as any;
  await (await call(admin, `/api/builds/${b.id}/turn`, 'POST', { message: null })).text();
  const built = usageLines().find((l) => l.kind === 'build')!;
  assert.deepEqual([built.courseId, built.buildId, built.userId], ['gardening-101', b.id, admin]);
  assert.equal(readHistory().some((h) => h.spend === 'build' && h.buildId === b.id), true);
  saveSettings({ ...getSettings(), rates: rates(100) });
});

test('spend aggregation: per course, learner, run, lesson, finished-run average; lines without a course are ignored', () => {
  fs.writeFileSync(dataFile('usage.jsonl'), JSON.stringify({ userId: bob, model: 'haiku', credits: 999 }) + '\n');   // an old line
  const course = loadCourse('steps-demo');
  const r1 = createEnrollment(course, 80, 'claude', 'old', bob), r2 = createEnrollment(course, 80, 'claude', 'old', cat);
  const tutor = (eid: string, userId: string, itemId: string) => recordUsage(userId, 'haiku', TURN, { courseId: 'steps-demo', enrollmentId: eid, itemId, kind: 'tutor' });
  tutor(r1.id, bob, 'l1'); tutor(r1.id, bob, 'l1'); tutor(r1.id, bob, 'l2');      // 150
  tutor(r2.id, cat, 'l1');                                                         // 50
  recordUsage(bob, 'haiku', TURN, { courseId: 'steps-demo', buildId: 'b1', kind: 'build' });     // 50 of building
  const s = creditsByCourse('steps-demo');
  assert.deepEqual([s.total, s.build, s.learners, s.runs, s.lessons], [250, 50, { [bob]: 150, [cat]: 50 }, { [r1.id]: 150, [r2.id]: 50 }, { l1: 150, l2: 50 }]);
  assert.deepEqual(s.averages, { perLearner: 100, perLesson: 66.67, perFinishedRun: null, finishedRuns: 0 });    // 200 credits in 3 (run, lesson) pairs
  saveProgress({ ...getProgress(r1.id)!, position: 'completed' });
  const done = creditsByCourse('steps-demo').averages;
  assert.deepEqual([done.perFinishedRun, done.finishedRuns], [150, 1]);
  assert.deepEqual(creditsByUser(bob), { 'steps-demo': 200 });
  assert.deepEqual(creditsByCourse('nothing'), { total: 0, build: 0, learners: {}, runs: {}, lessons: {}, averages: { perLearner: null, perLesson: null, perFinishedRun: null, finishedRuns: 0 } });
});

test('structure estimate: chat lessons, steps lessons with open steps plus ask replies, exams twice a graded answer', () => {
  // steps-demo: l1 has 2 open steps (2 x 100 + 3 x 50 = 350), l2 is a chat lesson (20 x 50 = 1000)
  assert.equal(structureEstimate(loadCourse('steps-demo')), 1350);
  // deep-demo: a chat lesson (1000) and an exam (2 x 100)
  assert.equal(structureEstimate(loadCourse('deep-demo')), 1200);
  // a price that does not divide: rounded up to a whole number
  saveSettings({ ...getSettings(), rates: rates(100.01) });
  assert.equal(structureEstimate(loadCourse('deep-demo')), 1201);
  saveSettings({ ...getSettings(), rates: rates(100) });
});

test('the estimate is saved outside the course folder; startup fills only the missing ones', () => {
  fs.rmSync(dataFile('course-estimates.json'), { force: true });
  ensureEstimates();
  const e = estimatesFile();
  assert.deepEqual(Object.keys(e).sort(), ['boiled-eggs', 'deep-demo', 'steps-demo', 'two-modules']);
  assert.deepEqual([e['steps-demo'].credits, e['steps-demo'].basis], [1350, 'structure']);
  assert.equal(fs.readdirSync(path.join(process.env.AI_TUTOR_COURSES!, 'steps-demo')).some((f) => f.includes('estimate')), false);
  fs.writeFileSync(dataFile('course-estimates.json'), JSON.stringify({ ...e, 'deep-demo': { credits: 7, basis: 'structure', at: 'x' } }));
  ensureEstimates();
  assert.equal(estimatesFile()['deep-demo'].credits, 7);
  saveEstimate('deep-demo');       // a publish replaces it
  assert.equal(estimatesFile()['deep-demo'].credits, 1200);
});

test('measured basis: after 3 finished runs with spend the average per finished run replaces the structure estimate', () => {
  fs.writeFileSync(dataFile('usage.jsonl'), '');
  const course = loadCourse('two-modules');
  saveEstimate('two-modules');
  const finish = (n: number) => {
    const p = createEnrollment(course, 80, 'claude', 'old', bob);
    for (let i = 0; i < n; i++) recordUsage(bob, 'haiku', TURN, { courseId: 'two-modules', enrollmentId: p.id, itemId: 'x1', kind: 'tutor' });
    saveProgress({ ...getProgress(p.id)!, position: 'completed' });
  };
  finish(2); finish(4);
  assert.equal(estimateOf('two-modules')!.basis, 'structure');
  finish(3);       // 100, 200, 150 credits
  const e = estimateOf('two-modules')!;
  assert.deepEqual([e.credits, e.basis, e.runs], [150, 'measured', 3]);
});

test('estimatedCredits is on the course list, the course page and the latest courses', async () => {
  const list = await get(admin, '/api/courses');
  const one = list.find((c: any) => c.id === 'steps-demo');
  assert.deepEqual([one.estimatedCredits, one.estimateBasis], [1350, 'structure']);
  assert.deepEqual(list.find((c: any) => c.id === 'two-modules').estimateBasis, 'measured');
  const page = await get(admin, '/api/courses/steps-demo');
  assert.deepEqual([page.estimatedCredits, page.estimateBasis], [1350, 'structure']);
  assert.equal(typeof page.creditsUsed, 'number');                         // the owner sees what it cost
  const latest = await get(null, '/api/latest-courses');
  assert.ok(latest.length > 0 && latest.every((c: any) => c.estimatedCredits > 0));
  assert.equal(latestCourses(50).find((c) => c.id === 'steps-demo')!.estimatedCredits, 1350);
});

test('course insights carry the credits block', async () => {
  const ins = await get(admin, '/api/courses/two-modules/insights');
  assert.deepEqual([ins.credits.total, ins.credits.perFinishedRun, ins.credits.finishedRuns, ins.credits.estimate], [450, 150, 3, { credits: 150, basis: 'measured' }]);
});

test('a learner page shows no spend; start page: the note compares the estimate with the balance', async () => {
  const page = await get(cat, '/api/courses/steps-demo');
  assert.equal(page.creditsUsed, null);
  gift({ userId: cat }, 500);
  const balance = creditsJson(getUser(cat)!)!.balance;
  assert.equal(page.estimatedCredits > balance, true);
  // util.js is a browser script with top-level DOM code: evaluate only these two helpers
  const src = fs.readFileSync(new URL('../public/util.js', import.meta.url), 'utf8');
  const fns = ['const fmtCredits', 'function startCreditsNote'].map((n) => src.match(new RegExp(`^${n}[\\s\\S]*?^(?:}|const .*;)$|^${n}.*;$`, 'm'))![0]).join('\n');
  const ctx: any = {};
  vm.runInNewContext(fns + ';this.note = startCreditsNote;', ctx);
  const enough = ctx.note(180, 420), short = ctx.note(1350, 420);
  assert.deepEqual([enough.text, enough.short, enough.warning], ['This course needs about 180 credits. You have 420.', false, '']);
  assert.deepEqual([short.text, short.short], ['This course needs about 1,350 credits. You have 420.', true]);
  assert.match(short.warning, /run out of credits/);
  assert.equal(ctx.note(null, 420), null);
});

test('My Team: each course line of a member carries the credits they used on it', () => {
  const team = createBusiness('Acme', cat);
  joinBusiness(team.inviteCode, bob);
  const m = teamJson(getBusiness(team.id)!).members.find((x) => x.userId === bob)!;
  assert.deepEqual(m.courses.map((c) => [c.title, c.credits]), [['Two Modules', 450], ['Steps Demo', 0]]);
});
