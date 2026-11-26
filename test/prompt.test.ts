import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import { createEnrollment } from '../src/enrollment.ts';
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
  assert.ok(prompt.length < 20000);
  assert.ok(!prompt.includes('Green-grey ring'));   // l2 lesson body
});

test('deep course: style header says deep and placement is included when the file exists', () => {
  const course = loadCourse('deep-demo');
  const prompt = buildSystemPrompt(course, createEnrollment(course, 80, 'claude', 'sonnet'));
  assert.match(prompt, /\(style: deep\)/);
  assert.match(prompt, /# Placement/);
});

test('turn message mentions a changed pass mark only when it changed', () => {
  const course = loadCourse('boiled-eggs');
  const p = createEnrollment(course, 80, 'claude', 'sonnet');
  assert.match(buildTurnMessage(p.id, null, p), /opened the console/);
  p.session = { engine: 'claude', id: 's', turns: 1, passMarkSeen: 80 };
  assert.equal(buildTurnMessage(p.id, 'hi', p), 'hi');
  p.passMark = 95;
  assert.equal(buildTurnMessage(p.id, 'hi', p), '[Pass mark changed to 95.] hi');
});
