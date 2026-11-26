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
