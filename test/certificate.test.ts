import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-cert-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.cpSync(path.join(import.meta.dirname, 'fixtures', 'courses'), process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { createEnrollment, appendAttempt, saveProgress, getProgress } = await import('../src/enrollment.ts');
const { splitPoints } = await import('../src/certificate.ts');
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

const ann = signIn('Ann Lee', 'ann@example.com');
const bob = signIn('Bob', 'bob@example.com');
const run = createEnrollment(loadCourse('steps-demo'), 80, 'claude', 'haiku', ann.id);
const get = (who: string) => fetch(`${base}/api/enrollments/${run.id}/certificate`, { headers: { cookie: `ai_tutor_user=${who}` } });

test('a run that is not completed has no certificate (409), and only its owner can ask', async () => {
  assert.equal((await get(ann.id)).status, 409);
  assert.equal((await get(bob.id)).status, 404);
});

test('the certificate uses corrected grades and first-try accuracy', async () => {
  const item = (name: string, earned: number, max: number) => ({ name, earned, max, deductions: [] });
  appendAttempt(run.id, { type: 'rubric', assessmentId: 'l1-a1', gateId: 'l1', kind: 'assessment', scenario: 's',
    items: [{ name: 'Arithmetic', max: 60 }, { name: 'Reasoning', max: 40 }], at: '2026-01-01T00:00:00Z' });
  appendAttempt(run.id, { type: 'grade', assessmentId: 'l1-a1', feedback: '', at: '2026-01-01T00:01:00Z',
    result: { items: [item('Arithmetic', 30, 60), item('Reasoning', 40, 40)], total: 70, critical: false } });
  appendAttempt(run.id, { type: 'correction', assessmentId: 'l1-a1', feedback: '', reason: 'tutor slip', at: '2026-01-01T00:02:00Z',
    result: { items: [item('Arithmetic', 60, 60), item('Reasoning', 40, 40)], total: 100, critical: false } });
  appendAttempt(run.id, { type: 'step', itemId: 'l1', stepId: 's4', answer: 'A', correct: false, at: '2026-01-01T00:03:00Z' });
  appendAttempt(run.id, { type: 'step', itemId: 'l1', stepId: 's4', answer: 'B', correct: true, at: '2026-01-01T00:04:00Z' });
  appendAttempt(run.id, { type: 'step', itemId: 'l1', stepId: 's5', answer: '900', correct: true, at: '2026-01-01T00:05:00Z' });
  saveProgress({ ...getProgress(run.id)!, position: 'completed' });

  const res = await get(ann.id);
  assert.equal(res.status, 200);
  const c = await res.json() as any;
  assert.equal(c.learner, 'Ann Lee');
  assert.equal(c.course.title, 'Steps Demo');
  assert.equal(c.passMark, 80);
  assert.equal(c.averageScore, 100);
  assert.equal(c.gradedCount, 1);
  assert.deepEqual(c.strengths.map((s: any) => s.text), ['Arithmetic — 100% of points', 'Reasoning — 100% of points']);
  assert.deepEqual(c.weaknesses.map((s: any) => s.text), ['Queues quick checks — 1 of 2 right first time']);
});

test('points split into the best and the weakest, never both, and 100% is never a weak point', () => {
  const pts = [100, 95, 90, 80, 75, 60, 40, 30].map((pct) => ({ text: `p${pct}`, pct }));
  const { strengths, weaknesses } = splitPoints(pts);
  assert.deepEqual(strengths.map((p) => p.pct), [100, 95, 90, 80]);
  assert.deepEqual(weaknesses.map((p) => p.pct), [30, 40, 60, 75]);
  assert.deepEqual(splitPoints([{ text: 'a', pct: 100 }, { text: 'b', pct: 100 }]).weaknesses, []);
  assert.deepEqual(splitPoints([{ text: 'a', pct: 50 }]).strengths, []);
});
