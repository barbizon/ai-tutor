import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

// own temp courses (a copy of steps-demo) and data dirs: publishing must never touch the real or fixture courses
const fixtures = path.join(import.meta.dirname, 'fixtures', 'courses');
const courses = fs.mkdtempSync(path.join(os.tmpdir(), 'courses-'));
fs.cpSync(path.join(fixtures, 'steps-demo'), path.join(courses, 'steps-demo'), { recursive: true });
process.env.AI_TUTOR_COURSES = courses;
process.env.AI_TUTOR_FAKE_ENGINE = '1';
process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
const { createServer } = await import('../src/server.ts');
const { buildSystemPrompt, buildTaskMessage } = await import('../src/builder.ts');
const { getBuild } = await import('../src/builds.ts');
const { loadCourse } = await import('../src/courses.ts');
const { signedIn } = await import('./helpers.ts');
const { appendAttempt, appendCorrection } = await import('../src/enrollment.ts');

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  signedIn(base);
});
after(() => { server.close(); });

const post = (url: string, body: unknown = {}) => fetch(base + url, { method: 'POST', body: JSON.stringify(body) });
const json = async (url: string) => (await fetch(base + url)).json() as Promise<any>;
const events = async (res: Response) => (await res.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const detail = (bid: string) => json(`/api/builds/${bid}`);

async function waitFor(bid: string, phases: string[]) {
  for (let i = 0; i < 200; i++) {
    const d = await detail(bid);
    if (phases.includes(d.build.phase)) return d;
    await sleep(25);
  }
  throw new Error(`build ${bid} never reached ${phases}`);
}

const newBuild = async (title: string, description = 'About things') =>
  (await (await post('/api/builds', { title, description, category: 'Gardening', model: 'sonnet' })).json()) as any;

// a build taken to the outline phase
async function outlined(title: string, description?: string) {
  const b = await newBuild(title, description);
  await events(await post(`/api/builds/${b.id}/turn`, { message: 'OUTLINE please' }));
  return b.id as string;
}

test('creating a build validates the input and starts in the interview phase', async () => {
  assert.equal((await post('/api/builds', { title: '', description: 'x', model: 'sonnet' })).status, 400);
  assert.equal((await post('/api/builds', { title: 'x', description: ' ', category: 'c', model: 'sonnet' })).status, 400);
  assert.equal((await post('/api/builds', { title: 'x', description: 'x', model: 'sonnet' })).status, 400);
  assert.equal((await post('/api/builds', { title: 'x', description: 'x', category: '  ', model: 'sonnet' })).status, 400);
  assert.equal((await post('/api/builds', { title: 'x', description: 'x', category: 'c'.repeat(61), model: 'sonnet' })).status, 400);
  const b = await newBuild('Gardening 101');
  assert.equal(b.phase, 'interview');
  assert.equal(b.courseId, 'gardening-101');
  assert.equal(b.category, 'Gardening');
  const trimmed = await (await post('/api/builds', { title: 'T', description: 'd', category: '  Cooking ', model: 'sonnet' })).json() as any;
  assert.equal(trimmed.category, 'Cooking');
  assert.equal((await json('/api/builds')).find((x: any) => x.id === b.id).progress.total, 0);
  assert.equal((await fetch(base + '/api/builds/nope')).status, 404);
});

test('the opening turn asks a question and stores the messages; OUTLINE moves the build to the outline phase', async () => {
  const b = await newBuild('Opening');
  const ev = await events(await post(`/api/builds/${b.id}/turn`, { message: null }));
  assert.ok(ev.some((e) => e.type === 'text') && ev.at(-1).type === 'done');
  let d = await detail(b.id);
  assert.equal(d.build.phase, 'interview');
  assert.deepEqual(d.messages.map((m: any) => m.role), ['tutor']);
  assert.match(d.messages[0].text, /\[\[choices: Short \| Long\]\]/);
  assert.equal(d.build.session, 'fake-1');
  assert.deepEqual(d.build.usage, { input: 10, cached: 0, output: 5 });

  await events(await post(`/api/builds/${b.id}/turn`, { message: 'OUTLINE' }));
  d = await detail(b.id);
  assert.equal(d.build.phase, 'outline');
  assert.equal(d.build.outline.id, 'opening');
  assert.deepEqual(d.messages.map((m: any) => m.role), ['tutor', 'learner', 'tutor']);
});

test('a turn is refused outside interview and outline, and while another turn runs', async () => {
  const id = await outlined('Phases');
  assert.equal((await post(`/api/builds/${id}/fix`)).status, 409);
  assert.equal((await post(`/api/builds/${id}/publish`)).status, 409);
  assert.equal((await post(`/api/builds/${id}/resume`)).status, 409);
  assert.equal((await post(`/api/builds/nope/approve`)).status, 404);
  await post(`/api/builds/${id}/approve`);
  assert.deepEqual(await (await post(`/api/builds/${id}/turn`, { message: 'x' })).json(), { error: 'phase' });
  await waitFor(id, ['review']);
});

test('approve generates every unit to review with no errors; publish moves the draft into courses', async () => {
  const id = await outlined('Full Run');
  assert.equal((await post(`/api/builds/${id}/approve`)).status, 200);
  assert.equal((await post(`/api/builds/${id}/approve`)).status, 409);
  const d = await waitFor(id, ['review']);
  assert.deepEqual(d.build.units.map((u: any) => [u.id, u.status]), [['course', 'done'], ['l1', 'done'], ['l2', 'done']]);
  assert.deepEqual(d.validation, { errors: [], warnings: [] });
  assert.ok(d.files.includes('course.yaml') && d.files.includes(path.join('modules', 'm1', 'l1.steps.yaml')));
  assert.equal(d.build.usage.output, 5 * 4);       // opening-free: outline turn + 3 units
  assert.equal((await json(`/api/builds/${id}/file?path=tutor.md`)).path, 'tutor.md');

  const res = await post(`/api/builds/${id}/publish`);
  assert.deepEqual(await res.json(), { courseId: 'full-run' });
  assert.ok(fs.existsSync(path.join(courses, 'full-run', 'course.yaml')));
  assert.equal((await json('/api/courses')).some((c: any) => c.id === 'full-run'), true);
  assert.equal((await detail(id)).build.phase, 'published');
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.AI_TUTOR_DATA!, 'course-estimates.json'), 'utf8'))['full-run'];     // the estimate is saved at publish
  assert.deepEqual([saved.basis, saved.credits > 0], ['structure', true]);
});

test('publish with validator errors is refused with 409 and the errors', async () => {
  const id = await outlined('Broken');
  await post(`/api/builds/${id}/approve`);
  await waitFor(id, ['review']);
  fs.rmSync(path.join(process.env.AI_TUTOR_DATA!, 'builds', id, 'draft', 'broken', 'tutor.md'));
  const res = await post(`/api/builds/${id}/publish`);
  assert.equal(res.status, 409);
  const body = await res.json() as any;
  assert.equal(body.error, 'invalid');
  assert.deepEqual(body.errors, ['tutor.md is missing']);
  assert.ok(!fs.existsSync(path.join(courses, 'broken')));
});

test('BADUNIT: l2 fails after 2 fix rounds, generation goes on, review shows it, Fix with AI repairs it', async () => {
  const id = await outlined('Bad Unit', 'BADUNIT');
  await post(`/api/builds/${id}/approve`);
  const d = await waitFor(id, ['review']);
  const l2 = d.build.units.find((u: any) => u.id === 'l2');
  assert.equal(l2.status, 'failed');
  assert.match(l2.errors[0], /^l2: step s2: answer "Z" is not among the options/);
  assert.equal(d.build.units.find((u: any) => u.id === 'l1').status, 'done');
  assert.equal(d.validation.errors.length, 1);
  assert.equal((await post(`/api/builds/${id}/publish`)).status, 409);
  // 3 engine calls for l2 (first write + 2 fix rounds) plus course, l1 and the outline turn
  assert.equal(d.build.usage.output, 5 * 6);

  const ev = await events(await post(`/api/builds/${id}/fix`));
  assert.ok(ev.some((e) => e.type === 'text') && ev.at(-1).type === 'done');
  const after = await detail(id);
  assert.equal(after.build.phase, 'review');
  assert.deepEqual(after.validation, { errors: [], warnings: [] });
  assert.equal(after.build.units.find((u: any) => u.id === 'l2').status, 'done');
});

test('stop mid-generation pauses, resume finishes', async () => {
  const id = await outlined('Pausing', 'SLOW');
  await post(`/api/builds/${id}/approve`);
  await sleep(100);
  const stopped = await (await post(`/api/builds/${id}/stop`)).json() as any;
  assert.equal(stopped.phase, 'stopped');
  const d = await detail(id);
  assert.equal(d.build.phase, 'stopped');
  assert.ok(d.build.units.every((u: any) => u.status !== 'running'));
  assert.equal(d.build.units[0].status, 'todo');
  assert.equal((await post(`/api/builds/${id}/approve`)).status, 409);
  assert.equal((await post(`/api/builds/${id}/resume`)).status, 200);
  const done = await waitFor(id, ['review']);
  assert.ok(done.build.units.every((u: any) => u.status === 'done'));
});

test('fill-steps copies the course, makes units of the lessons without steps, and publish keeps the previous folder', async () => {
  assert.equal((await post('/api/builds/fill-steps', { courseId: 'nope', model: 'sonnet' })).status, 404);
  const res = await post('/api/builds/fill-steps', { courseId: 'steps-demo', model: 'sonnet' });
  const b = await res.json() as any;
  assert.equal(b.kind, 'fill-steps');
  assert.equal(b.phase, 'generating');
  assert.equal(b.category, 'Testing');
  assert.equal(b.language, 'en');           // the course's own language
  assert.deepEqual(b.units, [{ id: 'l2', status: 'todo' }]);
  const d = await waitFor(b.id, ['review']);
  assert.deepEqual(d.build.units, [{ id: 'l2', status: 'done' }]);
  assert.ok(d.files.includes('l2.steps.yaml') && d.files.includes('l1.steps.yaml'));
  assert.deepEqual(d.validation, { errors: [], warnings: [] });

  assert.equal((await json('/api/courses')).find((c: any) => c.id === 'steps-demo').missingSteps, 1);
  assert.deepEqual(await (await post(`/api/builds/${b.id}/publish`)).json(), { courseId: 'steps-demo' });
  assert.ok(fs.existsSync(path.join(courses, 'steps-demo', 'l2.steps.yaml')));
  assert.ok(fs.existsSync(path.join(process.env.AI_TUTOR_DATA!, 'builds', b.id, 'previous', 'steps-demo', 'course.yaml')));
  assert.ok(!fs.existsSync(path.join(process.env.AI_TUTOR_DATA!, 'builds', b.id, 'previous', 'steps-demo', 'l2.steps.yaml')));
  assert.equal((await json('/api/courses')).find((c: any) => c.id === 'steps-demo').missingSteps, 0);
  assert.equal((await post('/api/builds/fill-steps', { courseId: 'steps-demo', model: 'sonnet' })).status, 400);
});

test('revise: one unit, the lesson insights in its prompt, a diff to review, publish replaces the course and keeps previous/', async () => {
  const enrolled = await (await post('/api/courses/steps-demo/enroll', { passMark: 80, model: 'sonnet' })).json() as any;
  appendAttempt(enrolled.id, { type: 'step', itemId: 'l1', stepId: 's4', answer: 'A', correct: false, at: new Date().toISOString() });
  appendCorrection(enrolled.id, { itemId: 'l1', enrollmentId: enrolled.id, courseId: 'steps-demo', at: new Date().toISOString(), stepId: 's4',
    concept: 'rates', learnerSaid: 'a rate is a total', correction: 'a rate is per time', cause: 'missing-prerequisite' });
  assert.equal((await post(`/api/enrollments/${enrolled.id}/comments`, { itemId: 'l1', stepId: 's4', text: 'The queue picture confused me' })).status, 200);

  assert.equal((await post('/api/builds/revise', { courseId: 'nope', itemId: 'l1', model: 'sonnet' })).status, 404);
  assert.equal((await post('/api/builds/revise', { courseId: 'steps-demo', itemId: 'zzz', model: 'sonnet' })).status, 404);
  const before = fs.readFileSync(path.join(courses, 'steps-demo', 'l1.md'), 'utf8');
  const stepsBefore = fs.readFileSync(path.join(courses, 'steps-demo', 'l1.steps.yaml'), 'utf8');

  const b = await (await post('/api/builds/revise', { courseId: 'steps-demo', itemId: 'l1', model: 'sonnet' })).json() as any;
  assert.deepEqual([b.kind, b.phase, b.itemId, b.units], ['revise', 'generating', 'l1', [{ id: 'l1', status: 'todo' }]]);
  const d = await waitFor(b.id, ['review']);
  assert.deepEqual(d.build.units, [{ id: 'l1', status: 'done' }]);
  assert.deepEqual(d.validation, { errors: [], warnings: [] });
  assert.deepEqual(d.changes.map((c: any) => c.path), ['l1.md']);
  assert.equal(d.changes[0].before, before);
  assert.match(d.changes[0].after, /Worked example \(revised\)/);

  const prompt = buildTaskMessage(getBuild(b.id)!, 'unit', 'l1');
  assert.match(prompt, /Your task now: revise lesson l1 \(Queues\)/);
  assert.match(prompt, /Learner evidence for lesson l1/);
  assert.match(prompt, /Teach “rates” earlier/);
  assert.match(prompt, /Learner comments[\s\S]*step s4: The queue picture confused me/);
  assert.match(prompt, /Which is a throughput\?/);             // the current steps file is in the prompt
  assert.match(prompt, /A \*\*backlog\*\* is work that waits/);

  assert.deepEqual(await (await post(`/api/builds/${b.id}/publish`)).json(), { courseId: 'steps-demo' });
  assert.match(fs.readFileSync(path.join(courses, 'steps-demo', 'l1.md'), 'utf8'), /\(revised\)/);
  assert.equal(fs.readFileSync(path.join(courses, 'steps-demo', 'l1.steps.yaml'), 'utf8'), stepsBefore);
  assert.equal(fs.readFileSync(path.join(process.env.AI_TUTOR_DATA!, 'builds', b.id, 'previous', 'steps-demo', 'l1.md'), 'utf8'), before);
});

test('the file route stays inside the draft', async () => {
  const id = await outlined('Traversal');
  for (const p of ['../build.json', '/etc/hosts', '..%2F..%2Fbuild.json']) {
    assert.equal((await fetch(`${base}/api/builds/${id}/file?path=${p}`)).status, 400, p);
  }
  assert.equal((await fetch(`${base}/api/builds/${id}/file?path=missing.md`)).status, 400);
});

test('delete removes the build folder, also while generating', async () => {
  const id = await outlined('Deleting', 'SLOW');
  await post(`/api/builds/${id}/approve`);
  await sleep(50);
  assert.equal((await fetch(`${base}/api/builds/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${base}/api/builds/${id}`)).status, 404);
  assert.ok(!fs.existsSync(path.join(process.env.AI_TUTOR_DATA!, 'builds', id)));
});

test('the unit prompts carry the format contract, the outline and the earlier lessons', async () => {
  const id = await outlined('Prompts');
  await post(`/api/builds/${id}/approve`);
  await waitFor(id, ['review']);
  const b = getBuild(id)!;
  const system = buildSystemPrompt(b, 'unit');
  const { fakeInputs } = await import('../src/engines/fake.ts');
  const sent = fakeInputs.filter((i) => i.systemPrompt.includes(`Course id: ${b.courseId}\n`) &&!i.systemPrompt.includes('Mode: interview'));
  assert.ok(sent.length >= 3);
  assert.ok(sent.every((i) => i.systemPrompt === system));  // what was really sent to the engine, unit by unit
  assert.ok(system.startsWith('# Course builder'));
  assert.match(system, /## Folder layout/);
  assert.match(system, /"id": "l1"/);
  assert.equal(buildSystemPrompt(b, 'fix'), system);       // one system prompt for every unit and fix call: one cache entry
  assert.doesNotMatch(system, /^(Mode|Unit):/m);
  assert.doesNotMatch(system, /Your task now|Earlier lessons/);
  assert.match(buildTaskMessage(b, 'unit', 'course'), /^Mode: unit\nUnit: course\n[\s\S]*Your task now: unit "course"/);
  const l2 = buildTaskMessage(b, 'unit', 'l2');
  assert.match(l2, /Earlier lessons[\s\S]*l1: Lesson one\. Goal: First thing\. Key terms: Idea/);
  assert.equal(buildTaskMessage(b, 'unit', 'l2', false), 'Mode: unit\nUnit: l2\n\n');
  assert.match(buildSystemPrompt(b, 'interview'), /propose_outline/);
  assert.match(buildTaskMessage(b, 'fix'), /^Mode: fix\n/);
  for (const prompt of [buildSystemPrompt(b, 'interview'), system]) assert.match(prompt, /^Category: Gardening$/m);
  assert.equal(b.outline!.category, 'Gardening');
  assert.equal(loadCourse(b.courseId, path.join(process.env.AI_TUTOR_DATA!, 'builds', id, 'draft')).category, 'Gardening');
});

test('stop (the leave beacon) ends a running interview turn; generation is only stopped by its own stop', async () => {
  const b = await newBuild('Leaving');
  const turn = post(`/api/builds/${b.id}/turn`, { message: 'SLOW interview' }).then((r) => r.text());
  await sleep(50);
  await post(`/api/builds/${b.id}/stop`);
  await turn;
  assert.equal((await detail(b.id)).build.phase, 'interview');
  assert.ok(!(await json(`/api/builds/${b.id}`)).messages.some((m: any) => /How long/.test(m.text)));   // the answer was cut off
  assert.equal((await detail(b.id)).build.phase, 'interview');

  // a learner-side disconnect while the outline is approved: generation carries on to review
  const id = await outlined('Background', 'SLOW');
  await post(`/api/builds/${id}/approve`);
  await sleep(100);
  assert.equal((await detail(id)).build.phase, 'generating');
  await waitFor(id, ['review']);
});

test('comments: add, list, remove, validation', async () => {
  const id = await outlined('Commenting');
  await post(`/api/builds/${id}/approve`);
  await waitFor(id, ['review']);
  const c = (body: unknown) => post(`/api/builds/${id}/comments`, body);
  assert.equal((await c({ path: 'nope.md', text: 'x' })).status, 400);
  assert.equal((await c({ path: 'course.yaml', text: '   ' })).status, 400);
  assert.equal((await c({ path: 'course.yaml', text: 'x'.repeat(2001) })).status, 400);
  assert.equal((await c({ path: 'course.yaml', text: ' Shorter title\nplease ' })).status, 200);
  const b = await (await c({ path: 'tutor.md', text: 'More friendly' })).json() as any;
  assert.deepEqual(b.comments.map((x: any) => [x.path, x.text]), [['course.yaml', 'Shorter title\nplease'], ['tutor.md', 'More friendly']]);
  assert.ok(b.comments[0].at);
  assert.equal((await fetch(`${base}/api/builds/${id}/comments/5`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(`${base}/api/builds/${id}/comments/0`, { method: 'DELETE' })).status, 200);
  assert.deepEqual((await detail(id)).build.comments.map((x: any) => x.path), ['tutor.md']);
  // not in the review phase
  const early = await newBuild('Too early');
  assert.equal((await post(`/api/builds/${early.id}/comments`, { path: 'course.yaml', text: 'x' })).status, 409);
  assert.equal((await fetch(`${base}/api/builds/${early.id}/comments/0`, { method: 'DELETE' })).status, 409);
});

test('Fix with AI with only comments runs, resolves them and returns the diff of the fix', async () => {
  const id = await outlined('Comment Fix');
  await post(`/api/builds/${id}/approve`);
  const d = await waitFor(id, ['review']);
  assert.deepEqual(d.lastFix, []);
  const lesson = d.files.find((f: string) => f.endsWith('.md') && f !== 'tutor.md' && f !== 'README.md') ?? d.files.find((f: string) => f.endsWith('.md'));
  assert.ok(lesson);
  await post(`/api/builds/${id}/comments`, { path: lesson, text: 'Add a second example' });
  await post(`/api/builds/${id}/comments`, { path: 'course.yaml', text: 'Shorter title' });
  const ev = await events(await post(`/api/builds/${id}/fix`));
  assert.equal(ev.at(-1).type, 'done');
  const after = await detail(id);
  assert.deepEqual(after.build.comments, []);
  assert.deepEqual(after.build.resolvedComments.map((x: any) => x.text), ['Add a second example', 'Shorter title']);
  const md = after.lastFix.find((x: any) => x.path === lesson);
  assert.ok(md.after.includes('<!-- fixed: Add a second example -->'));
  assert.ok(!md.before.includes('fixed:'));
  assert.ok(after.lastFix.find((x: any) => x.path === 'course.yaml').after.includes('# fixed: Shorter title'));
});

// ---- parallel generation ----

const unitsOf = (d: any) => d.build.units as { id: string; status: string }[];

// polls the build until it leaves `generating`, returning every sample of the unit statuses
async function sampleUntilReview(bid: string, until = ['review']) {
  const samples: { id: string; status: string }[][] = [];
  for (let i = 0; i < 400; i++) {
    const d = await detail(bid);
    samples.push(unitsOf(d));
    if (until.includes(d.build.phase)) return { samples, d };
    await sleep(15);
  }
  throw new Error('never finished');
}

test('lessons are written 3 at a time, after the course unit ran alone; nothing is lost under parallel updates', async () => {
  const id = await outlined('Parallel Run', 'SLOW LESSONS=4');
  await post(`/api/builds/${id}/approve`);
  const { samples, d } = await sampleUntilReview(id);
  const running = (s: { id: string; status: string }[]) => s.filter((u) => u.status === 'running').length;
  assert.equal(Math.max(...samples.map(running)), 3);
  for (const s of samples) {
    const course = s.find((u) => u.id === 'course')!;
    const lessonsRunning = s.filter((u) => u.id !== 'course' && u.status === 'running').length;
    if (lessonsRunning) assert.equal(course.status, 'done');        // lessons only start once course.yaml exists
    if (course.status === 'running') assert.equal(running(s), 1);
  }
  assert.deepEqual(unitsOf(d).map((u) => [u.id, u.status]), [['course', 'done'], ['l1', 'done'], ['l2', 'done'], ['l3', 'done'], ['l4', 'done']]);
  assert.equal(d.build.usage.output, 5 * 6);                         // outline turn + course + 4 lessons
  assert.deepEqual(d.validation, { errors: [], warnings: [] });
});

test('stop aborts every running unit (back to todo, phase stopped); resume finishes the rest', async () => {
  const id = await outlined('Parallel Stop', 'SLOW LESSONS=4');
  await post(`/api/builds/${id}/approve`);
  for (let i = 0; i < 200; i++) {
    if (unitsOf(await detail(id)).filter((u) => u.status === 'running').length === 3) break;
    await sleep(15);
  }
  assert.equal(unitsOf(await detail(id)).filter((u) => u.status === 'running').length, 3);
  assert.equal(((await (await post(`/api/builds/${id}/stop`)).json()) as any).phase, 'stopped');
  const stopped = await detail(id);
  assert.deepEqual(unitsOf(stopped).map((u) => [u.id, u.status]), [['course', 'done'], ['l1', 'todo'], ['l2', 'todo'], ['l3', 'todo'], ['l4', 'todo']]);
  await sleep(400);
  assert.equal((await detail(id)).build.phase, 'stopped');           // nothing kept running or started behind the stop
  assert.equal((await post(`/api/builds/${id}/resume`)).status, 200);
  const done = await waitFor(id, ['review']);
  assert.ok(unitsOf(done).every((u) => u.status === 'done'));
  assert.equal(done.build.usage.output, 5 * 6);                      // aborted calls reported no usage
});

test('a lesson prompt lists the outline of all earlier lessons, the terms of the written ones, and what it may assume', async () => {
  const id = await outlined('Prompt Order', 'LESSONS=3');
  const b = getBuild(id)!;
  b.units = [{ id: 'course', status: 'done' }, ...['l1', 'l2', 'l3'].map((u) => ({ id: u, status: 'todo' as const }))];
  fs.mkdirSync(path.join(process.env.AI_TUTOR_DATA!, 'builds', id, 'draft'), { recursive: true });
  const { runFake } = await import('../src/engines/fake.ts');
  const noop = () => {};
  const call = (unit: string) => runFake({ enrollmentId: id, cwd: '', systemPrompt: buildSystemPrompt(getBuild(id)!, 'unit'), message: buildTaskMessage(getBuild(id)!, 'unit', unit) + 'x', model: 'm', sessionId: null, signal: new AbortController().signal, onEvent: noop });
  await call('course');
  await call('l1');                                                    // l1 written, l2 not
  const l3 = buildTaskMessage(getBuild(id)!, 'unit', 'l3');
  assert.match(l3, /l1: Lesson one\. Goal: First thing\. Key terms: Idea/);
  assert.match(l3, /l2: Lesson two\. Goal: Second thing\. Key terms: not written yet/);
  assert.match(l3, /may assume[\s\S]*goals/i);
  assert.doesNotMatch(buildTaskMessage(getBuild(id)!, 'unit', 'l1'), /Earlier lessons/);
});

test('the prompts carry the sizing rule: smallest course that reaches the outcomes, recommended option first', async () => {
  const b = await newBuild('Sizing');
  const rules = fs.readFileSync(path.join(import.meta.dirname, '..', 'platform', 'builder-rules.md'), 'utf8');
  assert.match(rules, /Size the course to the topic and the learner/);
  assert.match(rules, /about 8-12 steps/);
  const interview = buildSystemPrompt(getBuild(b.id)!, 'interview');
  assert.match(interview, /smallest course that reaches the outcomes/);
  assert.match(interview, /recommended option first.*\(recommended\)/s);
  assert.match(interview, /long division/);
});

test('the build language: validated, kept on the build, in the prompts and written into course.yaml', async () => {
  assert.equal((await post('/api/builds', { title: 'x', description: 'x', category: 'c', language: 'fr', model: 'sonnet' })).status, 400);
  const b = await (await post('/api/builds', { title: 'Hebrew Course', description: 'About things', category: 'Gardening', language: 'he', model: 'sonnet' })).json() as any;
  assert.equal(b.language, 'he');
  assert.match(buildSystemPrompt(getBuild(b.id)!, 'interview'), /^Language: Hebrew \(he\)$/m);
  await events(await post(`/api/builds/${b.id}/turn`, { message: 'OUTLINE please' }));
  assert.equal(getBuild(b.id)!.outline!.language, 'he');
  assert.match(buildTaskMessage(getBuild(b.id)!, 'unit', 'course'), /titles, category, language, style/);
  await post(`/api/builds/${b.id}/approve`);
  await waitFor(b.id, ['review']);
  assert.equal(loadCourse(b.courseId, path.join(process.env.AI_TUTOR_DATA!, 'builds', b.id, 'draft')).language, 'he');
});
