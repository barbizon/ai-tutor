import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-credits-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { signIn } = await import('../src/users.ts');
const { createBusiness, joinBusiness } = await import('../src/business.ts');
const { LIST_RATES, getSettings, planPrice, saveSettings } = await import('../src/settings.ts');
const { recordUsage } = await import('../src/usage.ts');
const { costFor, creditsFor, creditsJson, gift, readHistory } = await import('../src/credits.ts');
const { createEnrollment, getProgress } = await import('../src/enrollment.ts');
const { loadCourse } = await import('../src/courses.ts');
const { runTurn } = await import('../src/session.ts');
const { publishRubric } = await import('../src/tools.ts');
const { createThread, runThreadTurn } = await import('../src/threads.ts');
const { fakeModels } = await import('../src/engines/fake.ts');
const { getBuild } = await import('../src/builds.ts');
const { getUser } = await import('../src/users.ts');

let server: http.Server;
let base: string;
const A = signIn('Ann', 'ann@x.test').id;         // the first user is admin
const B = signIn('Bob', 'bob@x.test').id;         // a plain learner
const LEAD = signIn('Lea', 'lea@x.test').id;      // Team admin of Acme
const M = signIn('Max', 'max@x.test').id;         // Team learner of Acme
const acme = createBusiness('Acme', LEAD);
const TEAM = acme.id;
joinBusiness(acme.inviteCode, M);

before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const call = (who: string, method: string, url: string, body?: unknown) =>
  fetch(base + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { cookie: `ai_tutor_user=${who}` } });
const get = async (who: string, url: string) => (await call(who, 'GET', url)).json() as Promise<any>;
const noop = () => {};
const bal = (who: string): number => creditsJson(getUser(who)!)!.balance;
const usageLines = () => fs.readFileSync(path.join(process.env.AI_TUTOR_DATA!, 'usage.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const RATES = { haiku: { input: 1, written: 2, cached: 0.1, output: 5 }, sonnet: { input: 3, written: 6, cached: 0.3, output: 15 }, opus: { input: 15, written: 30, cached: 1.5, output: 75 } };
const setSettings = (patch: object) => saveSettings({ ...getSettings(), ...patch });

test('settings: credit defaults, admin PUT, validation, non-admins are refused', async () => {
  const s = getSettings();
  assert.deepEqual([s.markupPercent, s.freeStartUser, s.freeStartTeam, s.alertPercent], [200, 0.3, 0, 30]);
  assert.deepEqual(s.plans.map((p) => [p.name, p.credits, p.discountPercent]), [['Starter', 500, 0], ['Plus', 2000, 10], ['Pro', 5000, 20]]);
  assert.deepEqual(s.rates.sonnet, { input: 2, written: 4, cached: 0.1, output: 10 });     // the list prices are the defaults
  const next = { ...s, tutorModel: 'sonnet', gradingModel: 'opus', builderModel: 'haiku', rates: RATES, markupPercent: 150, freeStartUser: 0.2, freeStartTeam: 0.5, alertPercent: 25,
    plans: [{ id: 'starter', name: 'Starter', credits: 500, discountPercent: 0 }, { name: 'Big', credits: 9000, discountPercent: 15 }] };
  assert.equal((await call(A, 'PUT', '/api/admin/settings', next)).status, 200);
  const saved = getSettings();
  assert.deepEqual([saved.markupPercent, saved.freeStartUser, saved.freeStartTeam, saved.alertPercent, saved.rates.opus.output, saved.rates.opus.written], [150, 0.2, 0.5, 25, 75, 30]);
  assert.equal(saved.plans[1].name, 'Big');
  assert.equal(saved.plans[1].discountPercent, 15);
  assert.ok(saved.plans[1].id);                                    // a new plan gets an id
  // each card saves only its own fields
  assert.equal((await call(A, 'PUT', '/api/admin/settings', { markupPercent: 100, alertPercent: 40 })).status, 200);
  assert.deepEqual([getSettings().markupPercent, getSettings().alertPercent, getSettings().tutorModel, getSettings().plans.length], [100, 40, 'sonnet', 2]);
  // a null rate means the list price
  assert.equal((await call(A, 'PUT', '/api/admin/settings', { rates: { ...RATES, opus: { input: null, written: null, cached: null, output: null } } })).status, 200);
  assert.deepEqual(getSettings().rates.opus, LIST_RATES.opus);
  for (const bad of [{ ...next, tutorModel: 'gpt' }, { ...next, markupPercent: -1 }, { ...next, alertPercent: 101 }, { ...next, freeStartUser: -1 },
    { ...next, rates: { ...RATES, opus: { input: -1, written: 0, cached: 0, output: 0 } } }, { ...next, rates: { haiku: RATES.haiku } },
    { ...next, plans: [{ name: '', credits: 5 }] }, { ...next, plans: [{ name: 'X', credits: 0 }] }, { ...next, plans: [{ name: 'X', credits: 5, discountPercent: 100 }] },
    { ...next, plans: [{ name: 'X', credits: 5, discountPercent: -5 }] }, { ...next, plans: 'x' }]) {
    assert.equal((await call(A, 'PUT', '/api/admin/settings', bad)).status, 400);
  }
  assert.equal((await call(B, 'GET', '/api/admin/settings')).status, 403);
  assert.equal((await call(B, 'PUT', '/api/admin/settings', next)).status, 403);
  // back to the numbers the tests below use
  setSettings({ rates: RATES, markupPercent: 200, freeStartUser: 0.3, freeStartTeam: 0, alertPercent: 30, plans: s.plans });
});

test('plan price comes from the credits (1 credit = 1 cent) minus the discount', async () => {
  assert.equal(planPrice({ credits: 500, discountPercent: 0 }), 5);
  assert.equal(planPrice({ credits: 2000, discountPercent: 10 }), 18);
  assert.equal(planPrice({ credits: 5000, discountPercent: 20 }), 40);
  assert.equal(planPrice({ credits: 999, discountPercent: 15 }), 8.49);
  assert.equal(planPrice({ credits: 700 }), 7);
  const plans = await get(B, '/api/plans');
  assert.deepEqual(plans.map((p: any) => [p.name, p.price]), [['Starter', 5], ['Plus', 18], ['Pro', 40]]);
  const pub = await (await fetch(base + '/api/public-plans')).json() as any;
  assert.deepEqual([pub.freeCredits, pub.plans.map((p: any) => [p.credits, p.discountPercent, p.price])], [30, [[500, 0, 5], [2000, 10, 18], [5000, 20, 40]]]);
});

test('settings stored by an older install are migrated and nulls take the defaults', () => {
  const file = path.join(process.env.AI_TUTOR_DATA!, 'settings.json');
  const keep = fs.readFileSync(file, 'utf8');
  // margin 3 = 200% markup; the free starts (AI cost then) become what the user gets; no write rate = 2x that model's input; nulls = list price; the price label is dropped
  fs.writeFileSync(file, JSON.stringify({ tutorModel: 'haiku', margin: 3, freeStartUser: 0.1, freeStartTeam: 0.5,
    rates: { haiku: { input: 0.3, cached: null, output: 1 }, sonnet: { input: null, cached: null, output: null } },
    plans: [{ id: 'plus', name: 'Plus', credits: 2000, price: '$18' }] }));
  const s = getSettings();
  assert.deepEqual([s.markupPercent, s.freeStartUser, s.freeStartTeam], [200, 0.3, 1.5]);
  assert.deepEqual(s.rates.haiku, { input: 0.3, written: 0.6, cached: 0.01, output: 1 });
  assert.deepEqual(s.rates.sonnet, LIST_RATES.sonnet);
  assert.deepEqual(s.rates.opus, LIST_RATES.opus);                  // a model missing from the file
  assert.deepEqual(s.plans, [{ id: 'plus', name: 'Plus', credits: 2000, discountPercent: 0 }]);
  assert.equal('margin' in s, false);
  fs.writeFileSync(file, JSON.stringify({ margin: 1.5 }));
  assert.equal(getSettings().markupPercent, 50);
  fs.writeFileSync(file, '{}');
  assert.deepEqual(getSettings().rates, LIST_RATES);                // an empty install gets the list prices
  fs.writeFileSync(file, keep);
});

test('cost math: four rates per model, markup %, 2 decimals', () => {
  // sonnet: (1000 × 3 + 500 × 6 + 2000 × 0.3 + 500 × 15) / 1e6 = 0.0141 USD, × (1 + 200%) × 100 = 4.23 credits
  assert.equal(creditsFor('sonnet', { input: 1000, written: 500, cached: 2000, output: 500 }), 4.23);
  assert.equal(creditsFor('sonnet', { input: 1000, written: 0, cached: 2000, output: 500 }), 3.33);
  assert.equal(creditsFor('haiku', { input: 1000, written: 0, cached: 2000, output: 500 }), round((1000 + 200 + 2500) / 1e6 * 300));
  assert.equal(creditsFor('opus', { input: 0, written: 1_000_000, cached: 0, output: 0 }), 9000);     // a cache write is its own rate
  assert.equal(creditsFor('opus', { input: 0, written: 0, cached: 1_000_000, output: 0 }), 450);
  setSettings({ markupPercent: 100 });
  assert.equal(creditsFor('sonnet', { input: 1000, written: 0, cached: 2000, output: 500 }), 2.22);
  setSettings({ markupPercent: 0 });
  assert.equal(creditsFor('sonnet', { input: 1000, written: 0, cached: 2000, output: 500 }), 1.11);   // no markup: our cost in cents
  setSettings({ markupPercent: 200 });
  assert.equal(costFor(undefined, { input: 5, written: 5, cached: 5, output: 5 }), 0);
  setSettings({ rates: RATES });
});
const round = (n: number) => Math.round(n * 100) / 100;

test('free start: once per user on first sign-in, converted at 100 credits per dollar; admins get it too; a team starts with the team setting', async () => {
  assert.equal((await call(B, 'GET', '/api/session')).status, 200);
  assert.equal(bal(B), 30);                                         // $0.30 × 100
  assert.equal(creditsJson(getUser(B)!)!.lastAdded, 30);
  recordUsage(B, 'sonnet', { input: 1000, written: 0, cached: 2000, output: 500 });
  assert.equal(bal(B), 26.67);
  await call(B, 'GET', '/api/session');
  assert.equal(bal(B), 26.67);                                      // not given again
  assert.equal(readHistory().filter((h) => h.key === `user:${B}` && h.kind === 'free').length, 1);
  assert.equal(bal(A), 30);                                         // an admin gets the free start in their own wallet
  assert.equal(readHistory().filter((h) => h.key === `user:${A}` && h.kind === 'free').length, 1);
  assert.equal(bal(M), 0);                                          // a Team learner pays from the team wallet, which starts at 0
  assert.equal((await get(M, '/api/credits')).team, 'Acme');
  setSettings({ freeStartTeam: 0.5 });
  const tim = signIn('Tim', 'tim@x.test').id;
  createBusiness('Beta', tim);
  assert.equal(bal(tim), 50);                                       // $0.50 × 100, in the new team's wallet
  setSettings({ freeStartTeam: 0 });
});

test('a team member is charged to the team wallet, everyone else to their own, an admin to their own too', () => {
  gift({ teamId: TEAM }, 100);
  const own = bal(M);
  assert.equal(own, 100);
  const bobBefore = bal(B);
  recordUsage(M, 'sonnet', { input: 1000, written: 0, cached: 2000, output: 500 });
  assert.equal(bal(M), 96.67);                                      // the team wallet went down
  assert.equal(bal(B), bobBefore);
  recordUsage(B, 'sonnet', { input: 1000, written: 0, cached: 2000, output: 500 });
  assert.equal(bal(B), round(bobBefore - 3.33));
  assert.equal(bal(LEAD), 96.67);                                   // the Team admin shares the team wallet
  const adminBefore = bal(A);
  recordUsage(A, 'sonnet', { input: 1000, written: 0, cached: 2000, output: 500 });
  assert.equal(bal(A), round(adminBefore - 3.33));                  // an admin pays like anyone, from their own wallet
  assert.equal(readHistory().filter((h) => h.kind === 'use' && h.userId === A).at(-1)!.key, `user:${A}`);
  assert.equal(bal(M), 96.67);                                      // no team wallet was touched
  assert.equal(readHistory().filter((h) => h.kind === 'use' && h.userId === M).at(-1)!.key, `team:${TEAM}`);
});

test('every AI turn records its model, new, written, cached and output tokens, and the credits used', async () => {
  fs.rmSync(path.join(process.env.AI_TUTOR_DATA!, 'usage.jsonl'), { force: true });
  recordUsage(B, 'opus', { input: 10, written: 7, cached: 20, output: 5 });
  assert.deepEqual(usageLines().map(({ at: _, ...l }) => l), [{ userId: B, model: 'opus', input: 10, written: 7, cached: 20, output: 5, credits: creditsFor('opus', { input: 10, written: 7, cached: 20, output: 5 }) }]);

  // real turns: the tutor model for a normal turn and an ask thread, the grading model for grading
  setSettings({ tutorModel: 'sonnet', gradingModel: 'opus', builderModel: 'haiku' });
  fs.rmSync(path.join(process.env.AI_TUTOR_DATA!, 'usage.jsonl'), { force: true });
  const p = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'old', B);
  fakeModels.length = 0;
  await runTurn(p.id, 'hello', noop);
  assert.equal(publishRubric(p.id, { gateId: 'l1', kind: 'assessment', scenario: 's', items: [{ name: 'a', max: 100 }] }).ok, true);
  await runTurn(p.id, 'my answer', noop);
  const q = createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'old', B);
  const ask = createThread(q.id, { itemId: 'l1', stepId: 's6', mode: 'ask' });
  await runThreadTurn(q.id, ask.id, 'why?', null, noop);
  const grade = createThread(q.id, { itemId: 'l1', stepId: 's6', mode: 'grade' });
  await runThreadTurn(q.id, grade.id, 'my work', null, noop);
  assert.deepEqual(fakeModels, ['sonnet', 'opus', 'sonnet', 'opus']);
  assert.deepEqual(usageLines().map((l) => [l.model, l.input, l.cached, l.output]), [['sonnet', 10, 0, 5], ['opus', 10, 0, 5], ['sonnet', 10, 0, 5], ['opus', 10, 0, 5]]);
  assert.equal(getProgress(p.id)!.model, 'old');
});

test('a new build takes the builder model; its turns are charged to the author (an admin pays from their own wallet)', async () => {
  const b = await (await call(A, 'POST', '/api/builds', { title: 'T', description: 'd', category: 'c', model: 'opus' })).json() as any;
  assert.equal(getBuild(b.id)!.model, 'haiku');
});

test('alerts use what was added last: the percentage of lastAdded, the amber and red levels come from it', async () => {
  gift({ userId: B }, 200);
  const c = (await get(B, '/api/credits'));
  assert.equal(c.lastAdded, 200);
  assert.equal(c.alertPercent, 30);
  assert.ok(c.balance > 200);                                       // what was left plus the gift
  assert.ok(c.topUpAt);
  recordUsage(B, 'opus', { input: 0, written: 0, cached: 0, output: 1_000_000 });   // 75 USD of AI: far more than the wallet holds
  const after = await get(B, '/api/credits');
  assert.ok(after.balance <= 0);
  assert.equal(after.lastAdded, 200);                               // a use does not change what was added last
});

test('at 0 AI routes return 402 no-credits before the CLI; non-AI routes keep working', async () => {
  const run = await (await call(B, 'POST', '/api/courses/boiled-eggs/enroll', { passMark: 80 })).json() as any;
  const before = fakeModels.length;
  const res = await call(B, 'POST', `/api/enrollments/${run.id}/turn`, { message: 'hi' });
  assert.equal(res.status, 402);
  assert.deepEqual(await res.json(), { error: 'no-credits' });
  const out = signIn('Oli', 'oli@x.test').id;
  recordUsage(out, 'opus', { input: 0, written: 0, cached: 0, output: 1_000_000 });
  const outRun = await (await call(out, 'POST', '/api/courses/boiled-eggs/enroll', { passMark: 80 })).json() as any;
  assert.equal((await call(out, 'POST', `/api/enrollments/${outRun.id}/turn`, { message: 'hi' })).status, 402);
  assert.equal(fakeModels.length, before);

  // steps mode: a multiple-choice check is graded without the AI, so it still works; an open question needs credits
  const q = await (await call(out, 'POST', '/api/courses/steps-demo/enroll', { passMark: 80 })).json() as any;
  assert.equal((await call(out, 'GET', `/api/enrollments/${q.id}/player`)).status, 200);
  assert.equal((await call(out, 'POST', `/api/enrollments/${q.id}/player/thread`, { stepId: 's1', mode: 'ask', message: 'hi' })).status, 402);
  for (let st = await get(out, `/api/enrollments/${q.id}/player`); st.current.type !== 'choice'; st = await get(out, `/api/enrollments/${q.id}/player`)) {
    assert.equal((await call(out, 'POST', `/api/enrollments/${q.id}/player/next`, {})).status, 200);
  }
  assert.equal((await call(out, 'POST', `/api/enrollments/${q.id}/player/answer`, { answer: 'A' })).status, 200);
  assert.equal((await call(out, 'GET', '/api/courses')).status, 200);
  assert.equal((await call(out, 'GET', '/api/credits')).status, 200);
  // admins are blocked too once their own wallet is empty, and run again after a gift
  const run2 = await (await call(A, 'POST', '/api/courses/boiled-eggs/enroll', { passMark: 80 })).json() as any;
  assert.equal((await call(A, 'POST', `/api/enrollments/${run2.id}/turn`, { message: 'hi' })).status, 200);
  recordUsage(A, 'opus', { input: 0, written: 0, cached: 0, output: 1_000_000 });
  assert.equal((await call(A, 'POST', `/api/enrollments/${run2.id}/turn`, { message: 'hi' })).status, 402);
  assert.equal((await call(A, 'POST', '/api/admin/gift', { userId: A, credits: 100000 })).status, 200);
  assert.equal((await call(A, 'POST', `/api/enrollments/${run2.id}/turn`, { message: 'hi' })).status, 200);
});

test('a team out of credits stops its members, and a build pauses before the next unit', async () => {
  const lead2 = signIn('Lia', 'lia@x.test').id;
  const t = createBusiness('Gamma', lead2).id;
  assert.equal(bal(lead2), 0);
  const res = await call(lead2, 'POST', '/api/builds', { title: 'T', description: 'd', category: 'c' });
  assert.equal(res.status, 402);
  gift({ teamId: t }, 50);
  const b = await (await call(lead2, 'POST', '/api/builds', { title: 'Paused', description: 'SLOW', category: 'c' })).json() as any;
  await (await call(lead2, 'POST', `/api/builds/${b.id}/turn`, { message: 'OUTLINE please' })).text();
  assert.equal((await call(lead2, 'POST', `/api/builds/${b.id}/approve`)).status, 200);
  recordUsage(lead2, 'opus', { input: 0, written: 0, cached: 0, output: 1_000_000 });     // runs out while the course unit is being written
  let build = getBuild(b.id)!;
  for (let i = 0; i < 100 && build.phase === 'generating'; i++) { await new Promise((r) => setTimeout(r, 25)); build = getBuild(b.id)!; }
  assert.equal(build.phase, 'stopped');
  assert.ok(build.units.filter((u) => u.id !== 'course').every((u) => u.status === 'todo'));
  assert.equal((await call(lead2, 'POST', `/api/builds/${b.id}/resume`)).status, 402);
});

test('a plan request: the user asks, the admin approves, credits are added and the history says plan', async () => {
  const U = signIn('Uma', 'uma@x.test').id;
  await call(U, 'GET', '/api/session');
  const start = bal(U);
  assert.equal((await get(U, '/api/plans')).length, 3);
  assert.equal((await call(U, 'POST', '/api/credits/request', { planId: 'nope' })).status, 404);
  const sent = await call(U, 'POST', '/api/credits/request', { planId: 'plus' });
  assert.equal(sent.status, 200);
  assert.equal((await sent.json() as any).pending.plan, 'Plus');
  assert.equal((await call(U, 'POST', '/api/credits/request', { planId: 'pro' })).status, 409);   // one waiting request per wallet
  assert.equal(bal(U), start);                                       // nothing is added before the admin confirms
  const list = await get(A, '/api/admin/credit-requests');
  assert.deepEqual(list.map((r: any) => [r.status, r.wallet.name, r.plan.name]), [['pending', 'Uma', 'Plus']]);
  assert.equal((await call(U, 'POST', `/api/admin/credit-requests/${list[0].id}/approve`)).status, 403);
  assert.equal((await call(A, 'POST', `/api/admin/credit-requests/${list[0].id}/approve`)).status, 200);
  assert.equal(bal(U), start + 2000);
  assert.deepEqual(readHistory().filter((h) => h.key === `user:${U}` && h.kind === 'plan').map((h) => [h.delta, h.note]), [[2000, 'Plus']]);
  assert.equal((await call(A, 'POST', `/api/admin/credit-requests/${list[0].id}/approve`)).status, 409);   // no double approval
  assert.equal((await get(U, '/api/credits')).pending, null);
  assert.equal((await get(U, '/api/credits')).lastAdded, 2000);
});

test('declining a request closes it without adding credits', async () => {
  const U = signIn('Dan', 'dan@x.test').id;
  await call(U, 'GET', '/api/session');
  const start = bal(U);
  await call(U, 'POST', '/api/credits/request', { planId: 'starter' });
  const [r] = await get(A, '/api/admin/credit-requests');
  assert.equal((await call(A, 'POST', `/api/admin/credit-requests/${r.id}/decline`)).status, 200);
  assert.equal(bal(U), start);
  assert.deepEqual((await get(A, '/api/admin/credit-requests')).map((x: any) => x.status), ['declined', 'approved']);
  assert.equal((await call(U, 'POST', '/api/credits/request', { planId: 'starter' })).status, 200);       // a new one may follow
});

test('an admin gifts credits to a user or a team; bad amounts are refused; an admin can gift themselves', async () => {
  const start = bal(M);
  assert.equal((await call(A, 'POST', '/api/admin/gift', { teamId: TEAM, credits: 40 })).status, 200);
  assert.equal(bal(M), round(start + 40));
  assert.equal(readHistory().filter((h) => h.kind === 'gift' && h.key === `team:${TEAM}`).at(-1)!.delta, 40);
  assert.equal((await call(A, 'POST', '/api/admin/gift', { userId: B, credits: 12.5 })).status, 200);
  assert.equal(readHistory().filter((h) => h.kind === 'gift' && h.key === `user:${B}`).at(-1)!.delta, 12.5);
  assert.equal((await call(A, 'POST', '/api/admin/gift', { userId: B, credits: 0 })).status, 400);
  assert.equal((await call(A, 'POST', '/api/admin/gift', { userId: B, credits: 'x' })).status, 400);
  const adminBal = bal(A);
  assert.equal((await call(A, 'POST', '/api/admin/gift', { userId: A, credits: 5 })).status, 200);
  assert.equal(bal(A), round(adminBal + 5));
  assert.equal((await call(A, 'POST', '/api/admin/gift', { teamId: 'nope', credits: 5 })).status, 404);
  assert.equal((await call(B, 'POST', '/api/admin/gift', { userId: B, credits: 5 })).status, 403);
});

test('a team member cannot request credits for the team, a Team admin can; members see who to ask', async () => {
  const m = await get(M, '/api/credits');
  assert.deepEqual([m.team, m.canRequest], ['Acme', false]);
  const res = await call(M, 'POST', '/api/credits/request', { planId: 'starter' });
  assert.equal(res.status, 403);
  const l = await get(LEAD, '/api/credits');
  assert.deepEqual([l.team, l.canRequest], ['Acme', true]);
  assert.equal((await call(LEAD, 'POST', '/api/credits/request', { planId: 'starter' })).status, 200);
  assert.equal((await get(M, '/api/credits')).pending.plan, 'Starter');     // the whole team sees that a request is waiting
  const r = (await get(A, '/api/admin/credit-requests')).find((x: any) => x.wallet.name === 'Acme');
  assert.deepEqual([r.wallet.kind, r.wallet.name, r.by], ['team', 'Acme', 'Lea']);
  const before = bal(M);
  assert.equal((await call(A, 'POST', `/api/admin/credit-requests/${r.id}/approve`)).status, 200);
  assert.equal(bal(M), round(before + 500));
});

test('Admin pages show balances; My Team shows the team balance and credits each member used this month', async () => {
  const users = await get(A, '/api/admin/users');
  assert.equal(users.find((u: any) => u.id === A).credits, bal(A));
  assert.equal(users.find((u: any) => u.id === B).credits, bal(B));
  const teams = await get(A, '/api/admin/companies');
  assert.equal(teams.find((t: any) => t.id === TEAM).credits, bal(M));
  const team = await get(LEAD, '/api/business/team');
  assert.equal(team.credits.balance, bal(M));
  assert.equal(team.members.find((m: any) => m.userId === M).creditsUsed, 3.33);
  assert.equal(team.members.find((m: any) => m.userId === LEAD).creditsUsed, 0);
  assert.equal((await call(M, 'GET', '/api/business/team')).status, 403);
});

test('the session carries the paying wallet; the old token routes are gone', async () => {
  const s = await get(M, '/api/session');
  assert.equal(s.credits.team, 'Acme');
  assert.equal(s.tokens, undefined);
  assert.equal((await call(M, 'GET', '/api/tokens')).status, 404);
  assert.equal((await call(A, 'POST', `/api/admin/users/${B}/tokens`, { allowance: 5 })).status, 404);
  assert.equal((await get(A, '/api/session')).credits.balance, bal(A));       // an admin sees their own balance
});

/* ---------- plan chosen on the main page ---------- */
const signUp = async (name: string, email: string, extra: object = {}) => {
  const res = await fetch(base + '/api/session', { method: 'POST', body: JSON.stringify({ name, email, ...extra }) });
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  return { id: body.id as string, body };
};
const requestsOf = async (name: string) => (await get(A, '/api/admin/credit-requests')).filter((r: any) => r.wallet.name === name);

test('a new user who picks a paid plan gets the free start and a pending request for it', async () => {
  const { id, body } = await signUp('Pia', 'pia@x.test', { planId: 'plus' });
  assert.equal(bal(id), 30);
  assert.equal(body.plan, 'Plus');
  assert.equal(body.credits.pending.plan, 'Plus');
  assert.deepEqual((await requestsOf('Pia')).map((r: any) => [r.status, r.plan.name]), [['pending', 'Plus']]);
});

test('a new user with no plan, or the free start, gets only the free start', async () => {
  const { id, body } = await signUp('Nina', 'nina@x.test');
  assert.equal(bal(id), 30);
  assert.equal(body.plan, 'Free start');
  assert.equal(body.credits.pending, null);
  assert.equal((await requestsOf('Nina')).length, 0);
  const other = await signUp('Nick', 'nick@x.test', { planId: 'free' });
  assert.equal(other.body.plan, 'Free start');
  assert.equal((await requestsOf('Nick')).length, 0);
});

test('a returning user who picks a plan on the main page gets nothing new', async () => {
  const before = (await get(A, '/api/admin/credit-requests')).length;
  const { id, body } = await signUp('Bob Again', 'bob@x.test', { planId: 'pro' });
  assert.equal(id, B);
  assert.equal(body.plan, undefined);                                 // Bob was set up before plans were stored on users
  assert.equal((await get(A, '/api/admin/credit-requests')).length, before);
  const pia = await signUp('Pia', 'pia@x.test', { planId: 'pro' });
  assert.equal(pia.body.plan, 'Plus');                                // kept as it was
  assert.equal((await requestsOf('Pia')).length, 1);
});

test('signing up with a team invite code ignores the plan: the team pays, no request', async () => {
  const { id, body } = await signUp('Ivy', 'ivy@x.test', { planId: 'plus', inviteCode: acme.inviteCode });
  assert.equal(body.plan, 'Free start');
  assert.equal(body.credits.team, 'Acme');
  assert.equal((await get(A, '/api/admin/credit-requests')).some((r: any) => r.by === 'Ivy'), false);
  assert.equal(getUser(id)!.plan, 'Free start');
});

test('approving a request sets the user plan; declining a sign-up plan falls back to the free start', async () => {
  const [r] = await requestsOf('Pia');
  assert.equal((await call(A, 'POST', `/api/admin/credit-requests/${r.id}/approve`)).status, 200);
  const pia = signIn('Pia', 'pia@x.test');
  assert.equal(pia.plan, 'Plus');
  assert.equal(bal(pia.id), 30 + 2000);
  const { id } = await signUp('Dora', 'dora@x.test', { planId: 'pro' });
  const [d] = await requestsOf('Dora');
  await call(A, 'POST', `/api/admin/credit-requests/${d.id}/decline`);
  assert.equal(getUser(id)!.plan, 'Free start');
});

test('a custom request: the admin approves the exact credits, the history keeps the note; bad amounts are 400', async () => {
  const U = signIn('Cleo', 'cleo@x.test').id;
  await call(U, 'GET', '/api/session');
  const start = bal(U);
  for (const bad of [0, -5, 0.5, 'x', null, 1_000_001]) assert.equal((await call(U, 'POST', '/api/credits/request', { credits: bad })).status, 400);
  assert.equal((await call(U, 'POST', '/api/credits/request', { credits: 10, note: 'x'.repeat(201) })).status, 400);
  assert.equal((await get(U, '/api/credits')).pending, null);                      // nothing was stored
  const sent = await call(U, 'POST', '/api/credits/request', { credits: 750, note: ' Exam week ' });
  assert.equal(sent.status, 200);
  assert.equal((await sent.json() as any).pending.plan, 'Custom: 750 credits');
  assert.equal((await call(U, 'POST', '/api/credits/request', { credits: 100 })).status, 409);       // one pending per wallet
  assert.equal((await call(U, 'POST', '/api/credits/request', { planId: 'plus' })).status, 409);
  const r = (await get(A, '/api/admin/credit-requests')).find((x: any) => x.wallet.name === 'Cleo');
  assert.deepEqual([r.kind, r.plan, r.credits, r.price, r.note, r.askedByMember], ['custom', null, 750, 7.5, 'Exam week', false]);
  assert.equal((await call(A, 'POST', `/api/admin/credit-requests/${r.id}/approve`)).status, 200);
  assert.equal(bal(U), round(start + 750));
  assert.deepEqual(readHistory().filter((h) => h.key === `user:${U}` && h.kind === 'plan').map((h) => [h.delta, h.note]), [[750, 'Custom: 750 credits']]);
  assert.equal(getUser(U)!.plan, undefined);                                  // a custom amount is not a plan
  assert.equal((await get(U, '/api/credits')).lastAdded, 750);
});

test('a team member asks for the team: the Team admin and the platform admin see it, the Team admin can only decline, one pending per team', async () => {
  const start = bal(M);
  assert.equal((await call(M, 'POST', '/api/credits/request', { planId: 'starter' })).status, 403);   // members never pick plans
  assert.equal((await call(M, 'POST', '/api/credits/request', { credits: 0 })).status, 400);
  assert.equal((await call(M, 'POST', '/api/credits/request', { credits: 300, note: 'for the exam' })).status, 200);
  assert.equal((await get(LEAD, '/api/credits')).pending.plan, 'Custom: 300 credits');
  const mine = await get(LEAD, '/api/business/credit-requests');
  assert.deepEqual(mine.map((x: any) => [x.by, x.credits, x.price, x.note]), [['Max', 300, 3, 'for the exam']]);
  const admin = (await get(A, '/api/admin/credit-requests')).find((x: any) => x.askedByMember);
  assert.deepEqual([admin.wallet.kind, admin.wallet.name, admin.by], ['team', 'Acme', 'Max']);
  assert.equal((await call(M, 'POST', '/api/credits/request', { credits: 50 })).status, 409);          // the team already has one waiting
  assert.equal((await call(LEAD, 'POST', '/api/credits/request', { planId: 'starter' })).status, 409);
  assert.equal((await call(M, 'GET', '/api/business/credit-requests')).status, 403);
  assert.equal((await call(M, 'POST', `/api/business/credit-requests/${mine[0].id}/decline`)).status, 403);
  assert.equal((await call(LEAD, 'POST', `/api/admin/credit-requests/${mine[0].id}/approve`)).status, 403);   // only the platform admin approves
  assert.equal((await call(LEAD, 'POST', `/api/business/credit-requests/${mine[0].id}/decline`)).status, 200);
  assert.equal((await call(LEAD, 'POST', `/api/business/credit-requests/${mine[0].id}/decline`)).status, 409);
  assert.deepEqual(await get(LEAD, '/api/business/credit-requests'), []);
  assert.equal(bal(M), start);
  // a new ask is possible again, and this time the platform admin approves: the team gets the exact credits
  await call(M, 'POST', '/api/credits/request', { credits: 120 });
  const r = (await get(A, '/api/admin/credit-requests')).find((x: any) => x.status === 'pending' && x.askedByMember);
  assert.equal((await call(A, 'POST', `/api/admin/credit-requests/${r.id}/approve`)).status, 200);
  assert.equal(bal(M), round(start + 120));
  assert.deepEqual(await get(LEAD, '/api/business/credit-requests'), []);
  // a Team admin's own request is not a member ask
  await call(LEAD, 'POST', '/api/credits/request', { credits: 10 });
  assert.deepEqual(await get(LEAD, '/api/business/credit-requests'), []);
});

test('plans JSON carries the estimates, the same math as the averages and the paying models', async () => {
  const { AVERAGES } = await import('../src/settings.ts');
  const s = getSettings();
  const reply = creditsFor(s.tutorModel, AVERAGES.tutorReply), graded = creditsFor(s.gradingModel, AVERAGES.gradedAnswer);
  const plans = await get(B, '/api/plans');
  assert.ok(plans.length > 0);
  for (const p of plans) {
    assert.deepEqual(p.estimates, { tutorReplies: Math.floor(p.credits / reply), gradedAnswers: Math.floor(p.credits / graded) });
    assert.equal(p.repliesPerLesson, AVERAGES.tutorRepliesPerLesson);
  }
  const pub = await (await fetch(base + '/api/public-plans')).json() as any;
  assert.equal(pub.plans[0].estimates.tutorReplies, plans[0].estimates.tutorReplies);
  assert.equal(pub.freeEstimates.tutorReplies, Math.floor(pub.freeCredits / reply));
  const per = (await get(B, '/api/credits')).perCredit;
  assert.ok(Math.abs(per.tutorReplies - 1 / reply) < 1e-9);
  assert.equal((await get(A, '/api/admin/settings')).averages.tutorRepliesPerLesson, AVERAGES.tutorRepliesPerLesson);
  // a free turn (zero rates) has no estimate instead of a division by zero
  const zero = { input: 0, written: 0, cached: 0, output: 0 };
  const saved = getSettings();
  setSettings({ rates: { haiku: zero, sonnet: zero, opus: zero } });
  assert.equal((await get(B, '/api/plans'))[0].estimates.tutorReplies, null);
  saveSettings(saved);
});
