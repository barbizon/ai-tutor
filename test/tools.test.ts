import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import {
  appendMessage, createEnrollment, enrollmentDir, getProgress, readAttempts, saveProgress,
} from '../src/enrollment.ts';
import {
  advance, correctGrade, gateStatus, publishRubric, readCourse, recordGrade,
} from '../src/tools.ts';

const ID = 'boiled-eggs';
const rubric = [{ name: 'a', max: 60 }, { name: 'b', max: 40 }];
const examRubric = [{ name: 'concepts', max: 20 }, { name: 'practical', max: 45 }, { name: 'risks', max: 20 }, { name: 'defense', max: 15 }];
const sleep = () => new Promise((r) => setTimeout(r, 5));
const learner = (text = 'my answer') => appendMessage(ID, { role: 'learner', text, at: new Date().toISOString() });
const grade = (assessmentId: string, deduct: number) => recordGrade(ID, {
  assessmentId, critical: false, feedback: 'f',
  items: [{ name: 'a', deductions: deduct ? [{ reason: 'r', points: deduct }] : [] }, { name: 'b', deductions: [] }],
});

// publishes a rubric for l1-1, learner answers, then grades with `deduct` points off
async function gradedAssessment(kind: 'practice' | 'assessment', deduct: number) {
  const pub = publishRubric(ID, { gateId: 'l1', kind, scenario: 's', items: rubric });
  assert.ok(pub.ok, pub.text);
  const id = pub.text.match(/l1-a\d+/)![0];
  await sleep(); learner(); await sleep();
  const g = grade(id, deduct);
  assert.ok(g.ok, g.text);
  return id;
}

beforeEach(() => {
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  createEnrollment(loadCourse(ID), 80, 'claude', 'sonnet');
});

test('rubric must sum to 100', () => {
  assert.equal(publishRubric(ID, { gateId: 'l1', kind: 'practice', scenario: 's', items: [{ name: 'a', max: 50 }] }).ok, false);
});

test('exam rubric must equal the fixed split', () => {
  process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');
  after(() => { delete process.env.AI_TUTOR_COURSES; });
  const ID = 'deep-demo';
  const bad = publishRubric(ID, { gateId: 'exam-m1', kind: 'assessment', scenario: 's', items: rubric });
  assert.equal(bad.ok, false);
  assert.equal(publishRubric(ID, { gateId: 'exam-m1', kind: 'assessment', scenario: 's', items: examRubric }).ok, true);
});

test('grading before the learner answered is rejected', async () => {
  learner('old message');
  await sleep();
  const pub = publishRubric(ID, { gateId: 'l1', kind: 'assessment', scenario: 's', items: rubric });
  const g = grade(pub.text.match(/l1-a\d+/)![0], 0);
  assert.equal(g.ok, false);
  assert.match(g.text, /wait for the learner/);
});

test('grade after the learner answered passes; a second grade is rejected', async () => {
  const id = await gradedAssessment('assessment', 5);
  assert.equal(grade(id, 0).ok, false);
  assert.equal(readAttempts(ID).filter((r) => r.type === 'grade').length, 1);
});

test('grade text says PASSED', async () => {
  publishRubric(ID, { gateId: 'l1', kind: 'assessment', scenario: 's', items: rubric });
  await sleep(); learner(); await sleep();
  const g = grade('l1-a1', 0);
  assert.match(g.text, /100\/100.*PASSED/);
});

test('correctGrade changes the effective total and keeps the original', async () => {
  const id = await gradedAssessment('assessment', 30);       // 70
  const c = correctGrade(ID, {
    assessmentId: id, critical: false, reason: 'missed credit',
    items: [{ name: 'a', deductions: [{ reason: 'r', points: 5 }] }, { name: 'b', deductions: [] }],
  });
  assert.match(c.text, /95\/100/);
  const types = readAttempts(ID).map((r) => r.type);
  assert.deepEqual(types.filter((t) => t !== 'rubric'), ['grade', 'correction']);
  assert.ok(fs.existsSync(path.join(enrollmentDir(ID), 'attempts.jsonl')));
  assert.equal(correctGrade(ID, { assessmentId: id, critical: false, reason: ' ', items: [] }).ok, false);
});

test('advance is blocked until the gate is passed with an assessment', async () => {
  const blocked = advance(ID, { to: 'l2' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.text, /gate l1 not passed at pass mark 80/);
  await gradedAssessment('practice', 0);                       // practice does not count
  assert.equal(advance(ID, { to: 'l2' }).ok, false);
  await gradedAssessment('assessment', 10);                    // 90 >= 80
  assert.equal(advance(ID, { to: 'l2' }).ok, true);
  assert.equal(getProgress(ID)!.position, 'l2');
});

test('raising the pass mark reopens the gate', async () => {
  await gradedAssessment('assessment', 15);                    // 85
  const course = loadCourse(ID);
  const p = getProgress(ID)!;
  assert.equal(gateStatus(course, p, readAttempts(ID))['l1'], 'passed');
  p.passMark = 95;
  saveProgress(p);
  assert.equal(gateStatus(course, p, readAttempts(ID))['l1'], 'open');
  assert.equal(advance(ID, { to: 'l2' }).ok, false);
});

test('advance cannot skip ahead', () => {
  assert.equal(advance(ID, { to: 'l3-none' }).ok, false);
});

test('readCourse rejects paths outside the course', () => {
  assert.equal(readCourse(ID, { path: '../x' }).ok, false);
  assert.equal(readCourse(ID, { path: 'course.yaml' }).ok, true);
});
