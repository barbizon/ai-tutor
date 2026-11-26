import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRubric, computeResult, isPass } from '../src/grading.ts';

const ok = [{ name: 'a', max: 60 }, { name: 'b', max: 40 }];

test('rubric must sum to 100', () => {
  assert.ok(validateRubric([{ name: 'a', max: 60 }, { name: 'b', max: 30 }]));
  assert.equal(validateRubric(ok), null);
});

test('duplicate names rejected', () => {
  assert.ok(validateRubric([{ name: 'a', max: 50 }, { name: 'a', max: 50 }]));
});

test('fixed split must match exactly', () => {
  assert.ok(validateRubric(ok, { a: 50, b: 50 }));
  assert.equal(validateRubric(ok, { a: 60, b: 40 }), null);
});

test('computeResult computes earned and total', () => {
  const r = computeResult(ok, [
    { name: 'a', deductions: [] },
    { name: 'b', deductions: [{ reason: 'x', points: 5 }, { reason: 'y', points: 3 }] },
  ], false);
  assert.ok(typeof r !== 'string');
  assert.equal(r.items[1].earned, 32);
  assert.equal(r.total, 92);
});

test('missing item and over-deduction rejected', () => {
  assert.equal(typeof computeResult(ok, [{ name: 'a', deductions: [] }], false), 'string');
  assert.equal(typeof computeResult(ok, [
    { name: 'a', deductions: [{ reason: 'x', points: 61 }] },
    { name: 'b', deductions: [] },
  ], false), 'string');
});

test('isPass honours mark and critical flag', () => {
  assert.equal(isPass({ items: [], total: 95, critical: false }, 95), true);
  assert.equal(isPass({ items: [], total: 94, critical: false }, 95), false);
  assert.equal(isPass({ items: [], total: 100, critical: true }, 95), false);
});
