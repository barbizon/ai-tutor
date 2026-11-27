import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'validate-courses');
const { validateCourse } = await import('../src/validate.ts');

test('a valid course has no errors and no warnings', () => {
  assert.deepEqual(validateCourse('valid'), { errors: [], warnings: [] });
});

test('a missing lesson section is an error', () => {
  assert.deepEqual(validateCourse('missing-section').errors, ['a1: missing section "Tutor notes"']);
});

test('a rubricSplit that does not sum to 100 is an error', () => {
  assert.deepEqual(validateCourse('bad-split').errors, ['exam-m1: rubricSplit sums to 90, must be 100']);
});

test('a term used before its lesson is a warning, a term taught earlier is not', () => {
  const { errors, warnings } = validateCourse('forward-term');
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, ['a1: "Invariant" in Evidence is not in Key terms of this or an earlier lesson']);
});

test('a malformed Key terms line and a missing Practice line are errors', () => {
  const { errors } = validateCourse('malformed');
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^a1: malformed Key terms line/);
  assert.equal(errors[1], 'a1: Practice lacks the "Judged on" line');
});

test('a course the loader rejects is an error', () => {
  assert.match(validateCourse('no-such-course').errors[0], /^loader: course not found/);
});

test('a lesson file listed in course.yaml but missing is an error', () => {
  assert.deepEqual(validateCourse('missing-file').errors, ['a2: file missing: a2.md']);
});

test('a steps file with every kind of mistake lists each one', () => {
  assert.deepEqual(validateCourse('steps-bad').errors, [
    'a1: step s1: unknown type "lecture"',
    'a1: step s2: term "Missing" is not a Key term of this lesson',
    'a1: duplicate step id "s2"',
    'a1: step s3: answer "C" is not among the options',
    'a1: step s4: rubric must sum to 100, got 90',
    'a1: step s4: a gated step needs at least 2 variants',
    'a1: step s4: task lacks the "Format example" line',
    'a1: step s5: a short step needs at least one accept answer',
    'a1: step s6: a gated step must be kind: assessment',
    'a2: a gated lesson needs an open step with kind: assessment',
  ]);
});

test('a course with no lessons is an error', () => {
  assert.deepEqual(validateCourse('no-lessons').errors, ['the course has no lessons']);
});

test('the catalog skips a course folder the loader rejects instead of failing for everyone', async () => {
  const { listCourses } = await import('../src/courses.ts');
  const ids = listCourses().map((c) => c.id);     // wrong-id: a copied folder whose course.yaml still has the old id
  assert.ok(ids.includes('steps-bad'));
  assert.ok(!ids.includes('wrong-id'));
});

test('the steps-demo course validates clean', () => {
  process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');
  try {
    assert.deepEqual(validateCourse('steps-demo'), { errors: [], warnings: [] });
  } finally {
    process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'validate-courses');
  }
});

test('validateCourse reads from the given courses root', () => {
  const root = path.join(import.meta.dirname, 'fixtures', 'courses');
  assert.deepEqual(validateCourse('steps-demo', root), { errors: [], warnings: [] });
  assert.match(validateCourse('valid', root).errors[0], /^loader: course not found/);
});
