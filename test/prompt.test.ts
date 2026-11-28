import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import { appendAttempt, appendCorrection, appendNote, appendRecap, createEnrollment } from '../src/enrollment.ts';
import { buildSystemPrompt, buildTurnMessage } from '../src/prompt.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');


beforeEach(() => {
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
});

test('system prompt for a fresh enrollment', () => {
  const course = loadCourse('boiled-eggs');
  const prompt = buildSystemPrompt(course, createEnrollment(course, 80, 'claude', 'sonnet'));
  assert.match(prompt, /Tutor rules/);
  assert.match(prompt, /Course outline: How to Boil Eggs \(style: practical\)/);
  assert.match(prompt, /ice water/);               // l1 lesson text
  assert.ok(!prompt.includes('# Placement'));      // eggs has no placement.md
  assert.ok(!prompt.includes('## Threads'));       // thread turns have their own prompt
  assert.match(prompt, /## Teaching loop/);
  assert.ok(prompt.length < 20000);
  assert.ok(!prompt.includes('Green-grey ring'));   // l2 lesson body
});

test('deep course: style header says deep and placement is included when the file exists', () => {
  const course = loadCourse('deep-demo');
  const prompt = buildSystemPrompt(course, createEnrollment(course, 80, 'claude', 'sonnet'));
  assert.match(prompt, /\(style: deep\)/);
  assert.match(prompt, /# Placement/);
});

test('placement is only for the course\'s first item', () => {
  const course = loadCourse('deep-demo');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  assert.match(buildSystemPrompt(course, p), /# Placement/);
  assert.ok(course.items.length > 1);
  assert.ok(!buildSystemPrompt(course, { ...p, position: course.items[1].id }).includes('# Placement'));
});

test('category goes next to the course title, only when set', () => {
  const eggs = loadCourse('boiled-eggs');
  assert.match(buildSystemPrompt(eggs, createEnrollment(eggs, 80, 'claude', 'sonnet')), /^# Course outline: How to Boil Eggs .*\nCategory: Cooking$/m);
  const deep = loadCourse('deep-demo');
  assert.ok(!buildSystemPrompt(deep, createEnrollment(deep, 80, 'claude', 'sonnet')).includes('Category:'));
});

test('turn message mentions a changed pass mark only when it changed', () => {
  const course = loadCourse('boiled-eggs');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  assert.match(buildTurnMessage(p.id, null, p), /opened the console/);
  p.session = { engine: 'claude', id: 's', turns: 1, passMarkSeen: 80, position: p.position, context: 0 };
  assert.equal(buildTurnMessage(p.id, 'hi', p), 'hi');
  p.passMark = 95;
  assert.equal(buildTurnMessage(p.id, 'hi', p), '[Pass mark changed to 95.] hi');
});

test('outline lists only the current module in full', () => {
  const course = loadCourse('two-modules');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  const first = buildSystemPrompt(course, p);
  assert.match(first, /- x1 \(lesson, gated\): Lesson X1/);
  assert.match(first, /Module m2: Second \(2 items, 0 passed\)/);
  assert.ok(!first.includes('Lesson Y1'));
  const later = buildSystemPrompt(course, { ...p, position: 'y1' });
  assert.match(later, /Module m1: First \(2 items, 2 passed\)/);
  assert.match(later, /- y1 \(lesson\): Lesson Y1/);
  assert.ok(!later.includes('Lesson X1'));
});

test('digest carries the pending rubric, then the last grade with every deduction', () => {
  const course = loadCourse('boiled-eggs');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  assert.ok(!buildSystemPrompt(course, p).includes('exercise state'));
  appendAttempt(p.id, { type: 'rubric', assessmentId: 'l1-a1', gateId: 'l1', kind: 'assessment', scenario: 'Boil two eggs hard.',
    items: [{ name: 'doneness', max: 60 }, { name: 'peel', max: 40 }], at: '2026-11-26T10:00:00.000Z' });
  const pending = buildSystemPrompt(course, p);
  assert.match(pending, /Pending exercise l1-a1 \(assessment\), ungraded\. Scenario: Boil two eggs hard\./);
  assert.match(pending, /Published rubric: doneness 60; peel 40/);

  appendAttempt(p.id, { type: 'grade', assessmentId: 'l1-a1', feedback: 'f', at: '2026-11-26T10:05:00.000Z',
    result: { total: 70, critical: false, items: [
      { name: 'doneness', max: 60, earned: 40, deductions: [{ reason: 'too soft', points: 15 }, { reason: 'no timer', points: 5 }] },
      { name: 'peel', max: 40, earned: 30, deductions: [{ reason: 'cracked shell', points: 10 }] }] } });
  const graded = buildSystemPrompt(course, p);
  assert.ok(!graded.includes('Pending exercise'));
  assert.match(graded, /Last grade l1-a1 \(assessment\): 70\/100/);
  assert.match(graded, /- doneness 40\/60: -15 too soft; -5 no timer/);
  assert.match(graded, /- peel 30\/40: -10 cracked shell/);
});

test('learner notes are bounded to the last 15 entries, multi-line entries stay whole', () => {
  const course = loadCourse('boiled-eggs');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  for (let i = 1; i <= 20; i++) appendNote(p.id, `note ${i}`);
  appendNote(p.id, 'note 21 line one\nline two');
  const prompt = buildSystemPrompt(course, p);
  assert.ok(!prompt.includes('- note 6\n'));
  assert.match(prompt, /- note 7\n/);
  assert.match(prompt, /- note 21 line one\nline two/);
  assert.equal((prompt.match(/^- note \d+/gm) ?? []).length, 15);
});

test('"knows:" notes are always kept even beyond the last 15 entries', () => {
  const course = loadCourse('boiled-eggs');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  appendNote(p.id, 'knows: functional requirement, SLA');
  for (let i = 1; i <= 20; i++) appendNote(p.id, `note ${i}`);
  const prompt = buildSystemPrompt(course, p);
  assert.match(prompt, /- knows: functional requirement, SLA/);
  assert.equal((prompt.match(/^- note \d+/gm) ?? []).length, 15);
});

test('digest lists passed lessons after the scores, flattened and cut at 200 chars', () => {
  const course = loadCourse('boiled-eggs');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  assert.ok(!buildSystemPrompt(course, p).includes('Passed lessons:'));
  appendRecap(p.id, { itemId: 'l1', text: 'Showed: timing.\nWeak: ice bath.', at: '2026-11-26T10:00:00.000Z' });
  appendRecap(p.id, { itemId: 'l2', text: 'x'.repeat(300), at: '2026-11-26T11:00:00.000Z' });
  const prompt = buildSystemPrompt(course, { ...p, position: 'completed' });
  assert.match(prompt, /Passed lessons:\n- l1 Boil your eggs: Showed: timing\. Weak: ice bath\.\n- l2 Fix what went wrong: x{200}\n/);
  assert.ok(!prompt.includes('x'.repeat(201)));
  assert.ok(prompt.indexOf('Last scores:') < prompt.indexOf('Passed lessons:'));
});

test('the state lists the learner\'s last 5 own mix-ups, not tutor errors or unclear material', () => {
  const course = loadCourse('boiled-eggs');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  const add = (concept: string, cause: any) => appendCorrection(p.id, { itemId: 'l1', enrollmentId: p.id, courseId: course.id, at: new Date().toISOString(),
    concept, learnerSaid: `wrong about ${concept}`, correction: `right about ${concept}`, cause });
  assert.match(buildSystemPrompt(course, p), /Past corrections \(last 5\):\n- none yet/);
  for (let i = 1; i <= 6; i++) add(`c${i}`, 'misconception');
  add('mine', 'tutor-error');
  add('text', 'unclear-material');
  const prompt = buildSystemPrompt(course, p);
  assert.match(prompt, /- l1, c6: said "wrong about c6" → right about c6 \(misconception\)/);
  assert.doesNotMatch(prompt, /c1:/);
  assert.doesNotMatch(prompt, /mine:|text:/);
});
