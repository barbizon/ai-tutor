import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// tests use fixture courses and a temp data dir, never the real ones
const courses = fs.mkdtempSync(path.join(os.tmpdir(), 'courses-'));
process.env.AI_TUTOR_COURSES = courses;
const {
  appendBuildMessage, buildDir, createBuild, draftFiles, getBuild, listBuilds, readBuildMessages, recoverBuilds, saveBuild, slugFor, unitsFor,
} = await import('../src/builds.ts');

beforeEach(() => {
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
});

const make = (title = 'Course A') => createBuild({ kind: 'new', title, description: 'about it', category: 'Cat', model: 'sonnet' });

test('createBuild stores an interview-phase build that getBuild and listBuilds return', () => {
  const b = make('AI Native!');
  assert.match(b.id, /^b-\d{8}-\d{6}$/);
  assert.equal(b.phase, 'interview');
  assert.equal(b.courseId, 'ai-native');
  assert.deepEqual(getBuild(b.id), b);
  assert.equal(getBuild('nope'), null);
  const second = make('Other');
  assert.deepEqual(listBuilds().map((x) => x.id), [second.id, b.id]);
});

test('the slug is unique against courses and builds', () => {
  assert.equal(slugFor('AI Native!'), 'ai-native');
  fs.mkdirSync(path.join(courses, 'ai-native'));
  assert.equal(slugFor('AI Native!'), 'ai-native-2');
  make('AI Native!');
  assert.equal(slugFor('AI Native!'), 'ai-native-3');
  assert.equal(slugFor('a'.repeat(60)).length, 40);
  fs.rmdirSync(path.join(courses, 'ai-native'));
});

test('saveBuild updates updatedAt; messages round-trip', async () => {
  const b = make();
  await new Promise((r) => setTimeout(r, 5));
  saveBuild({ ...b, phase: 'review' });
  assert.equal(getBuild(b.id)!.phase, 'review');
  assert.notEqual(getBuild(b.id)!.updatedAt, b.updatedAt);
  appendBuildMessage(b.id, { role: 'learner', text: 'hi', at: 'now' });
  assert.deepEqual(readBuildMessages(b.id), [{ role: 'learner', text: 'hi', at: 'now' }]);
  assert.deepEqual(readBuildMessages('none'), []);
});

test('draftFiles lists the draft course files relative and sorted', () => {
  const b = make();
  const dir = path.join(buildDir(b.id), 'draft', b.courseId);
  fs.mkdirSync(path.join(dir, 'modules', 'm1'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'course.yaml'), 'x');
  fs.writeFileSync(path.join(dir, 'modules', 'm1', 'l1.md'), 'x');
  assert.deepEqual(draftFiles(b.id), ['course.yaml', path.join('modules', 'm1', 'l1.md')]);
});

test('unitsFor is the course unit then every lesson in order', () => {
  const lesson = (id: string) => ({ id, title: id, goal: 'g', gate: true });
  const units = unitsFor({ id: 'c', title: 't', description: '', audience: '', category: '', style: 'practical', defaultPassMark: 80, icon: '', color: '',
    modules: [{ id: 'm1', title: 'M', goal: 'g', lessons: [lesson('a'), lesson('b')] }, { id: 'm2', title: 'M', goal: 'g', lessons: [lesson('c')] }] });
  assert.deepEqual(units, [{ id: 'course', status: 'todo' }, { id: 'a', status: 'todo' }, { id: 'b', status: 'todo' }, { id: 'c', status: 'todo' }]);
});

test('recoverBuilds stops generating builds and puts running units back to todo', () => {
  const b = make();
  saveBuild({ ...b, phase: 'generating', units: [{ id: 'course', status: 'done' }, { id: 'a', status: 'running' }, { id: 'b', status: 'todo' }] });
  const other = make('Review one');
  saveBuild({ ...other, phase: 'review' });
  recoverBuilds();
  assert.equal(getBuild(b.id)!.phase, 'stopped');
  assert.deepEqual(getBuild(b.id)!.units.map((u) => u.status), ['done', 'todo', 'todo']);
  assert.equal(getBuild(other.id)!.phase, 'review');
});
