import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-coursefile-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { signIn, courseOwners } = await import('../src/users.ts');
const { makeAuthor } = await import('./helpers.ts');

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

const admin = signIn('Admin', 'admin@example.com');       // the first user owns every existing course
const ann = signIn('Ann', 'ann@example.com');
const bob = signIn('Bob', 'bob@example.com');
makeAuthor(ann.id); makeAuthor(bob.id);

// steps-demo as an upload file under another id
async function fileAs(id: string) {
  const file = await (await call(admin.id, 'GET', '/api/courses/steps-demo/export')).json() as any;
  return { ...file, id, files: { ...file.files, 'course.yaml': file.files['course.yaml'].replace('id: steps-demo', `id: ${id}`) } };
}

test('download gives every text file of the course, owner or admin only', async () => {
  assert.equal((await call(ann.id, 'GET', '/api/courses/steps-demo/export')).status, 403);
  fs.mkdirSync(path.join(process.env.AI_TUTOR_COURSES!, 'steps-demo', 'previous'));
  fs.writeFileSync(path.join(process.env.AI_TUTOR_COURSES!, 'steps-demo', 'previous', 'old.md'), 'old');
  const res = await call(admin.id, 'GET', '/api/courses/steps-demo/export');
  assert.match(res.headers.get('content-disposition') ?? '', /steps-demo-course-\d{4}-\d{2}-\d{2}\.json/);
  const file = await res.json() as any;
  assert.equal(file.format, 'ai-tutor-course');
  assert.equal(file.id, 'steps-demo');
  assert.deepEqual(Object.keys(file.files).sort(), ['course.yaml', 'l1.md', 'l1.steps.yaml', 'l2.md', 'module.md', 'tutor.md']);
  fs.rmSync(path.join(process.env.AI_TUTOR_COURSES!, 'steps-demo', 'previous'), { recursive: true });
});

test('a valid upload of a new id installs the course and makes the uploader its owner', async () => {
  const res = await call(ann.id, 'POST', '/api/courses/upload', await fileAs('ann-course'));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { courseId: 'ann-course', replaced: false });
  assert.equal(courseOwners()['ann-course'], ann.id);
  assert.equal(fs.existsSync(path.join(process.env.AI_TUTOR_COURSES!, 'ann-course', 'l1.steps.yaml')), true);
  assert.equal(((await (await call(ann.id, 'GET', '/api/courses')).json()) as any[]).find((c) => c.id === 'ann-course').canEdit, true);
  const listed = ((await (await call(ann.id, 'GET', '/api/courses')).json()) as any[]).find((c) => c.id === 'ann-course');
  assert.deepEqual([listed.estimateBasis, listed.estimatedCredits > 0], ['structure', true]);          // the estimate is saved with the upload
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.AI_TUTOR_DATA!, 'course-estimates.json'), 'utf8'))['ann-course'].basis, 'structure');
});

test('an invalid course shows its errors and installs nothing', async () => {
  const file = await fileAs('broken-course');
  delete file.files['tutor.md'];
  const res = await call(ann.id, 'POST', '/api/courses/upload', file);
  assert.equal(res.status, 409);
  const data = await res.json() as any;
  assert.ok(data.errors.includes('tutor.md is missing'));
  assert.equal(fs.existsSync(path.join(process.env.AI_TUTOR_COURSES!, 'broken-course')), false);
  assert.equal(courseOwners()['broken-course'], undefined);
});

test('an existing course can only be replaced by its owner or an admin, and the old version is kept', async () => {
  const file = await fileAs('ann-course');
  file.files['l2.md'] += '\nA new line.\n';
  assert.equal((await call(bob.id, 'POST', '/api/courses/upload', file)).status, 403);
  assert.equal((await call(bob.id, 'POST', '/api/courses/upload', await fileAs('steps-demo'))).status, 403);
  const res = await call(ann.id, 'POST', '/api/courses/upload', file);
  assert.deepEqual(await res.json(), { courseId: 'ann-course', replaced: true });
  assert.match(fs.readFileSync(path.join(process.env.AI_TUTOR_COURSES!, 'ann-course', 'l2.md'), 'utf8'), /A new line\./);
  const kept = fs.readdirSync(path.join(tmp, 'data', 'replaced-courses'));
  assert.equal(kept.length, 1);
  assert.match(kept[0], /^ann-course-/);
  assert.doesNotMatch(fs.readFileSync(path.join(tmp, 'data', 'replaced-courses', kept[0], 'l2.md'), 'utf8'), /A new line\./);
  assert.equal(courseOwners()['ann-course'], ann.id);
  assert.equal((await call(admin.id, 'POST', '/api/courses/upload', file)).status, 200);
});

test('wrong format, bad id and unsafe paths are refused', async () => {
  const file = await fileAs('safe-course');
  const status = async (body: unknown) => (await call(ann.id, 'POST', '/api/courses/upload', body)).status;
  assert.equal(await status({ ...file, format: 'ai-tutor-progress' }), 400);
  assert.equal(await status({ ...file, id: '../escape' }), 400);
  assert.equal(await status({ ...file, files: { ...file.files, '../x.md': 'x' } }), 400);
  assert.equal(await status({ ...file, files: { ...file.files, '/x.md': 'x' } }), 400);
  assert.equal(fs.existsSync(path.join(tmp, 'courses', 'safe-course')), false);
});
