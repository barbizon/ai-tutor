import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import { createEnrollment, getProgress, runNumber, runsOf, saveProgress } from '../src/enrollment.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let data: string;
beforeEach(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  process.env.AI_TUTOR_DATA = data;
});

test('a new run gets the id <courseId>-<YYYYMMDD-HHmmss> and does not store it in progress.json', () => {
  const p = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet');
  assert.match(p.id, /^boiled-eggs-\d{8}-\d{6}/);
  const stored = JSON.parse(fs.readFileSync(path.join(data, 'enrollments', p.id, 'progress.json'), 'utf8'));
  assert.equal(stored.courseId, 'boiled-eggs');
  assert.equal('id' in stored, false);
});

test('runs of one course are numbered by startedAt', () => {
  const course = loadCourse('boiled-eggs');
  const a = createEnrollment(course, 80, 'claude', 'sonnet');
  const b = createEnrollment(course, 80, 'claude', 'sonnet');
  saveProgress({ ...b, startedAt: '2000-01-01T00:00:00.000Z' });   // b is really the older run
  assert.equal(runNumber(getProgress(b.id)!), 1);
  assert.equal(runNumber(getProgress(a.id)!), 2);
  assert.deepEqual(runsOf('boiled-eggs').map((r) => r.id), [b.id, a.id]);
  assert.deepEqual(runsOf('deep-demo'), []);
});

test('the legacy directory without an explicit id loads as id ai-native-architect', () => {
  const dir = path.join(data, 'enrollments', 'ai-native-architect');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'progress.json'), JSON.stringify({
    courseId: 'boiled-eggs', passMark: 95, engine: 'claude', model: 'sonnet', position: 'l1',
    startedAt: '2026-11-26T08:06:52.277Z', lastActivityAt: '2026-11-26T08:17:43.982Z', session: null, tokens: { input: 0, output: 0 },
  }));
  const p = getProgress('ai-native-architect')!;
  assert.equal(p.id, 'ai-native-architect');
  assert.equal(p.courseId, 'boiled-eggs');
  assert.equal(runNumber(p), 1);
  saveProgress({ ...p, passMark: 90 });                              // saved back into the same directory
  assert.equal(getProgress('ai-native-architect')!.passMark, 90);
  assert.deepEqual(fs.readdirSync(path.join(data, 'enrollments')), ['ai-native-architect']);
});
