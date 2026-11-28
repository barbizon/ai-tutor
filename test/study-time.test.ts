import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import { createEnrollment, enrollmentDir, readActivity, recordBeat } from '../src/enrollment.ts';
import { exportProgress, importProgress } from '../src/progress-file.ts';
import { kindOf, readPeriods } from '../src/study-time.ts';

// tests use fixture courses and a scratch data dir, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let data: string;
beforeEach(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  process.env.AI_TUTOR_DATA = data;
});

const run = () => createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'sonnet').id;
const T = Date.UTC(2026, 10, 26, 19, 10);

test('beats 30 s apart on an explain step make one open period of 60 s learning', () => {
  const id = run();
  for (const s of [0, 30, 60]) recordBeat(id, 'l1', 's1', s === 0, T + s * 1000);
  const periods = readPeriods(id);
  assert.equal(periods.length, 1);
  assert.equal(periods[0].seconds, 60);
  assert.equal(periods[0].kinds.learning, 60);
  assert.equal(periods[0].start, new Date(T).toISOString());
  assert.equal(periods[0].end, new Date(T + 60_000).toISOString());
});

test('a gap over 45 s closes the period into sessions.jsonl, with its last beat as end', () => {
  const id = run();
  recordBeat(id, 'l1', 's1', true, T);
  recordBeat(id, 'l1', 's1', false, T + 30_000);
  recordBeat(id, 'l1', 's1', false, T + 200_000);
  recordBeat(id, 'l1', 's1', false, T + 230_000);
  const periods = readPeriods(id);
  assert.equal(periods.length, 2);
  assert.equal(periods[1].end, new Date(T + 30_000).toISOString());   // newest first, so the older one is last
  assert.equal(periods[1].seconds, 30);
  assert.equal(periods[0].start, new Date(T + 200_000).toISOString());
  assert.equal(fs.readFileSync(path.join(enrollmentDir(id), 'sessions.jsonl'), 'utf8').trim().split('\n').length, 1);
});

test('a learner back the next day: yesterday ends at its last beat, not stretched to today', () => {
  const id = run();
  recordBeat(id, 'l1', 's1', true, T);
  recordBeat(id, 'l1', 's1', false, T + 30_000);
  const next = T + 24 * 3600_000;
  recordBeat(id, 'l1', 's1', true, next);
  recordBeat(id, 'l1', 's1', false, next + 30_000);
  const [today, yesterday] = readPeriods(id);
  assert.equal(yesterday.end, new Date(T + 30_000).toISOString());
  assert.equal(today.start, new Date(next).toISOString());
});

test('two tabs with interleaved beats do not double the total or split the period', () => {
  const id = run();
  recordBeat(id, 'l1', 's1', true, T);          // tab A
  recordBeat(id, 'l1', 's1', true, T + 5_000);  // tab B opens
  recordBeat(id, 'l1', 's1', false, T + 20_000);
  recordBeat(id, 'l1', 's1', false, T + 25_000);
  const periods = readPeriods(id);
  assert.equal(periods.length, 1);
  assert.equal(periods[0].seconds, readActivity(id)!.total);
});

test('kinds: explain/example learning, choice/short checks, open practice exercise, open assessment assessment, no step chat', () => {
  const course = loadCourse('steps-demo');
  assert.equal(kindOf(course, 'l1', 's1'), 'learning');
  assert.equal(kindOf(course, 'l1', 's3'), 'learning');
  assert.equal(kindOf(course, 'l1', 's4'), 'checks');
  assert.equal(kindOf(course, 'l1', 's5'), 'checks');
  assert.equal(kindOf(course, 'l1', 's6'), 'exercise');
  assert.equal(kindOf(course, 'l1', 's7'), 'assessment');
  assert.equal(kindOf(course, 'l1', null), 'chat');
  assert.equal(kindOf(course, 'l2', 's1'), 'chat');   // l2 has no steps file
});

test('a chat-mode lesson counts as chat', () => {
  const id = run();
  recordBeat(id, 'l2', null, true, T);
  recordBeat(id, 'l2', null, false, T + 30_000);
  assert.equal(readPeriods(id)[0].kinds.chat, 30);
});

test('an old activity.json without open reads as no periods and keeps its total', () => {
  const id = run();
  fs.writeFileSync(path.join(enrollmentDir(id), 'activity.json'), JSON.stringify({ total: 90, lastBeatAt: 0, items: {} }));
  assert.deepEqual(readPeriods(id), []);
  assert.equal(readActivity(id)!.total, 90);
  recordBeat(id, 'l1', 's1', true, T);
  assert.equal(readActivity(id)!.total, 90);
});

test('a run restored from a progress file keeps its periods', () => {
  const id = run();
  recordBeat(id, 'l1', 's1', true, T);
  recordBeat(id, 'l1', 's1', false, T + 30_000);
  recordBeat(id, 'l1', 's1', false, T + 300_000);   // closes the first period into sessions.jsonl
  recordBeat(id, 'l1', 's1', false, T + 330_000);
  const file = exportProgress(id);
  const restored = importProgress(file, 'steps-demo', 'u1');
  assert.notEqual(restored.id, id);
  assert.equal(readPeriods(restored.id).length, 2);
});

test('the study-time route returns the owner\'s periods and refuses another user', async () => {
  const { createServer } = await import('../src/server.ts');
  const { signIn } = await import('../src/users.ts');
  const owner = signIn('Owner', 'owner@example.com'), other = signIn('Other', 'other@example.com');
  const id = createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'sonnet', owner.id).id;
  for (const s of [0, 30, 60]) recordBeat(id, 'l1', 's1', s === 0, T + s * 1000);
  const server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/enrollments/${id}/study-time`;
  try {
    const ok = await fetch(url, { headers: { cookie: `ai_tutor_user=${owner.id}` } });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.periods.length, 1);
    assert.equal(body.periods[0].seconds, 60);
    assert.equal(body.total, 60);
    assert.equal((await fetch(url, { headers: { cookie: `ai_tutor_user=${other.id}` } })).status, 404);
  } finally { server.close(); server.closeAllConnections(); }
});
