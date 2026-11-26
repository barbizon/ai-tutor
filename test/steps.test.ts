import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');
const { loadCourse } = await import('../src/courses.ts');
const { loadSteps, checkShort } = await import('../src/steps.ts');
import type { ShortStep } from '../src/steps.ts';

const course = loadCourse('steps-demo');
const item = (id: string) => course.items.find((i) => i.id === id)!;

test('loads every step type from the steps file', () => {
  const steps = loadSteps(course, item('l1'))!;
  assert.deepEqual(steps.map((s) => s.type), ['explain', 'explain', 'example', 'choice', 'short', 'open', 'open']);
  const gated = steps.at(-1) as any;
  assert.equal(gated.gate, true);
  assert.equal(gated.variants.length, 2);
  assert.equal(gated.rubric[0].max, 60);
});

test('a lesson without a steps file returns null', () => {
  assert.equal(loadSteps(course, item('l2')), null);
});

const short = loadSteps(course, item('l1'))!.find((s) => s.id === 's5') as ShortStep;

test('checkShort: a number answer with and without a unit, wrong numbers fail', () => {
  assert.ok(checkShort(short, '900'));
  assert.ok(checkShort(short, ' 900 requests '));
  assert.ok(!checkShort(short, '90'));
  assert.ok(!checkShort(short, '9000'));
});

test('checkShort: tolerance applies to the number', () => {
  const s: ShortStep = { id: 'x', type: 'short', question: 'q', accept: [{ number: 90, tolerance: 5 }] };
  assert.ok(checkShort(s, '94.5'));
  assert.ok(!checkShort(s, '96'));
});

test('checkShort: text matches case-insensitively and trimmed', () => {
  assert.ok(checkShort(short, '  Nine Hundred '));
  assert.ok(!checkShort(short, 'nine hundreds'));
});
