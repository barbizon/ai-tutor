import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-progfile-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { createEnrollment, appendAttempt, appendMessage, enrollmentDir, getProgress, saveThread, readAttempts } = await import('../src/enrollment.ts');
const { loadCourse } = await import('../src/courses.ts');
const { signIn } = await import('../src/users.ts');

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

const ann = signIn('Ann', 'ann@example.com');
const bob = signIn('Bob', 'bob@example.com');
const course = loadCourse('steps-demo');
const run = createEnrollment(course, 80, 'claude', 'haiku', ann.id);
appendAttempt(run.id, { type: 'step', itemId: 'l1', stepId: 's1', answer: 'A', correct: false, at: '2026-01-01T00:00:00Z' });
appendMessage(run.id, { role: 'learner', text: 'hello', at: '2026-01-01T00:00:00Z' });
saveThread(run.id, { id: 't1', itemId: 'l1', stepId: 's1', mode: 'ask', sessionId: 'old-session', at: '2026-01-01T00:00:00Z' });
fs.writeFileSync(path.join(enrollmentDir(run.id), 'learner-notes.md'), '- knows: tcp\n');

test('download returns every file of the run folder, owner only', async () => {
  assert.equal((await call(bob.id, 'GET', `/api/enrollments/${run.id}/export`)).status, 404);
  const res = await call(ann.id, 'GET', `/api/enrollments/${run.id}/export`);
  assert.match(res.headers.get('content-disposition') ?? '', /steps-demo-progress-\d{4}-\d{2}-\d{2}\.json/);
  const file = await res.json() as any;
  assert.equal(file.format, 'ai-tutor-progress');
  assert.equal(file.version, 1);
  assert.equal(file.courseId, 'steps-demo');
  assert.equal(file.enrollmentId, run.id);
  assert.deepEqual(Object.keys(file.files).sort(), ['attempts.jsonl', 'learner-notes.md', 'messages.jsonl', 'progress.json', 'threads/t1.json']);
});

test('upload restores the run as a new run of the uploader', async () => {
  const file = await (await call(ann.id, 'GET', `/api/enrollments/${run.id}/export`)).json();
  const res = await call(bob.id, 'POST', '/api/courses/steps-demo/progress', file);
  assert.equal(res.status, 200);
  const { id } = await res.json() as any;
  assert.notEqual(id, run.id);
  const p = getProgress(id)!;
  assert.equal(p.userId, bob.id);
  assert.equal(p.session, null);
  assert.equal(p.passMark, 80);
  assert.equal(readAttempts(id).length, 1);
  assert.equal(fs.readFileSync(path.join(enrollmentDir(id), 'learner-notes.md'), 'utf8'), '- knows: tcp\n');
  assert.equal(getProgress(run.id)!.userId, ann.id);
  const mine = await (await call(bob.id, 'GET', '/api/courses')).json() as any[];
  assert.equal(mine.find((c) => c.id === 'steps-demo').runs.length, 1);
});

test('upload refuses another course, a wrong format and unsafe paths with a plain message', async () => {
  const file = await (await call(ann.id, 'GET', `/api/enrollments/${run.id}/export`)).json() as any;
  const refused = async (url: string, body: unknown) => {
    const res = await call(bob.id, 'POST', url, body);
    assert.equal(res.status, 400);
    return ((await res.json()) as any).error as string;
  };
  assert.match(await refused('/api/courses/two-modules/progress', file), /different course/);
  assert.match(await refused('/api/courses/steps-demo/progress', { ...file, format: 'other' }), /not an ai-tutor-progress file/);
  assert.match(await refused('/api/courses/steps-demo/progress', { ...file, files: { ...file.files, '../evil.txt': 'x' } }), /not allowed/);
  assert.match(await refused('/api/courses/steps-demo/progress', { ...file, files: { ...file.files, '/etc/evil': 'x' } }), /not allowed/);
  assert.match(await refused('/api/courses/steps-demo/progress', { ...file, files: { 'messages.jsonl': '' } }), /progress\.json/);
  assert.equal(fs.existsSync(path.join(tmp, 'data', 'evil.txt')), false);
});
