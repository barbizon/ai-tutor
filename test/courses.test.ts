import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listCourses, loadCourse, readCourseFile } from '../src/courses.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

test('listCourses finds boiled-eggs', () => {
  assert.ok(listCourses().some((c) => c.id === 'boiled-eggs'));
});

test('category is loaded from course.yaml and defaults to empty', () => {
  assert.equal(loadCourse('boiled-eggs').category, 'Cooking');
  assert.equal(loadCourse('deep-demo').category, '');
});

test('items are flattened in course order', () => {
  const c = loadCourse('boiled-eggs');
  assert.deepEqual(c.items.map((i) => i.id), ['l1', 'l2']);
});

test('l1 is gated, l2 is not, and the course is practical', () => {
  const c = loadCourse('boiled-eggs');
  assert.equal(c.style, 'practical');
  assert.deepEqual(c.items.map((i) => i.gated), [true, false]);
});

test('style defaults to deep and exams are gated with a split summing to 100', () => {
  const c = loadCourse('deep-demo');
  assert.equal(c.style, 'deep');
  const exam = c.items.find((i) => i.id === 'exam-m1')!;
  assert.equal(exam.gated, true);
  assert.equal(Object.values(exam.rubricSplit!).reduce((a, b) => a + b, 0), 100);
});

test('readCourseFile rejects paths outside the course', () => {
  const c = loadCourse('boiled-eggs');
  assert.throws(() => readCourseFile(c, '../../package.json'));
});

test('loadCourse throws for a missing course', () => {
  assert.throws(() => loadCourse('nope'));
});

test('icon and color fall back to a default icon and a derived colour', () => {
  const c = loadCourse('boiled-eggs');
  assert.equal(c.icon, '📘');
  assert.match(c.color, /^hsl\(/);
  assert.equal(loadCourse('boiled-eggs').color, c.color);
});
