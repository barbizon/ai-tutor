import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listCourses, loadCourse, readCourseFile } from '../src/courses.ts';

test('listCourses finds boiled-eggs', () => {
  assert.ok(listCourses().some((c) => c.id === 'boiled-eggs'));
});

test('items are flattened in course order', () => {
  const c = loadCourse('boiled-eggs');
  assert.deepEqual(c.items.map((i) => i.id), ['l1-1', 'l1-2', 'exam-m1', 'l2-1']);
});

test('exam is gated and its split sums to 100', () => {
  const exam = loadCourse('boiled-eggs').items.find((i) => i.id === 'exam-m1')!;
  assert.equal(exam.gated, true);
  const sum = Object.values(exam.rubricSplit!).reduce((a, b) => a + b, 0);
  assert.equal(sum, 100);
});

test('readCourseFile rejects paths outside the course', () => {
  const c = loadCourse('boiled-eggs');
  assert.throws(() => readCourseFile(c, '../../package.json'));
});

test('loadCourse throws for a missing course', () => {
  assert.throws(() => loadCourse('nope'));
});
