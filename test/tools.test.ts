import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import {
  appendMessage, createEnrollment, enrollmentDir, getProgress, saveThread, readAttempts, readCorrections, readMessages, readRecaps, saveProgress,
} from '../src/enrollment.ts';
import {
  advance, correctGrade, gateStatus, logCorrection, publishRubric, readCourse, recordGrade, stageOf,
} from '../src/tools.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let ID: string;
const rubric = [{ name: 'a', max: 60 }, { name: 'b', max: 40 }];
const examRubric = [{ name: 'concepts', max: 20 }, { name: 'practical', max: 45 }, { name: 'risks', max: 20 }, { name: 'defense', max: 15 }];
const recap = 'Showed: timing. Weak: ice bath.';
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
  ID = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet').id;
});

test('rubric must sum to 100', () => {
  assert.equal(publishRubric(ID, { gateId: 'l1', kind: 'practice', scenario: 's', items: [{ name: 'a', max: 50 }] }).ok, false);
});

test('exam rubric must equal the fixed split', () => {
  const ID = createEnrollment(loadCourse('deep-demo'), 80, 'claude', 'sonnet').id;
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
  const blocked = advance(ID, { to: 'l2', recap });
  assert.equal(blocked.ok, false);
  assert.match(blocked.text, /gate l1 not passed at pass mark 80/);
  await gradedAssessment('practice', 0);                       // practice does not count
  assert.equal(advance(ID, { to: 'l2', recap }).ok, false);
  await gradedAssessment('assessment', 10);                    // 90 >= 80
  assert.equal(advance(ID, { to: 'l2', recap }).ok, true);
  assert.equal(getProgress(ID)!.position, 'l2');
});

test('raising the pass mark reopens the gate', async () => {
  await gradedAssessment('assessment', 15);                    // 85
  const course = loadCourse('boiled-eggs');
  const p = getProgress(ID)!;
  assert.equal(gateStatus(course, p, readAttempts(ID))['l1'], 'passed');
  p.passMark = 95;
  saveProgress(p);
  assert.equal(gateStatus(course, p, readAttempts(ID))['l1'], 'open');
  assert.equal(advance(ID, { to: 'l2', recap }).ok, false);
});

test('advance cannot skip ahead', () => {
  assert.equal(advance(ID, { to: 'l3-none', recap }).ok, false);
});

test('readCourse rejects paths outside the course', () => {
  assert.equal(readCourse(ID, { path: '../x' }).ok, false);
  assert.equal(readCourse(ID, { path: 'course.yaml' }).ok, true);
});

const stage = () => stageOf(loadCourse('boiled-eggs'), getProgress(ID)!, readAttempts(ID));

test('stage: learn until a rubric is published', () => {
  assert.deepEqual(stage(), { name: 'learn', attempt: 0 });
});

test('stage: exercise while the latest rubric has no grade', () => {
  publishRubric(ID, { gateId: 'l1', kind: 'practice', scenario: 's', items: rubric });
  assert.deepEqual(stage(), { name: 'exercise', kind: 'practice', attempt: 0 });
  publishRubric(ID, { gateId: 'l1', kind: 'assessment', scenario: 's', items: rubric });
  assert.deepEqual(stage(), { name: 'exercise', kind: 'assessment', attempt: 1 });
});

test('stage: graded below the pass mark, then retest is attempt 2', async () => {
  await gradedAssessment('assessment', 30);
  assert.deepEqual(stage(), { name: 'graded', kind: 'assessment', score: 70, attempt: 1 });
  publishRubric(ID, { gateId: 'l1', kind: 'assessment', scenario: 's', items: rubric });
  assert.deepEqual(stage(), { name: 'exercise', kind: 'assessment', attempt: 2 });
});

test('stage: passed once the gate passes; the next lesson starts at learn', async () => {
  await gradedAssessment('assessment', 5);
  assert.deepEqual(stage(), { name: 'passed', attempt: 1 });
  saveProgress({ ...getProgress(ID)!, position: 'l2' });
  assert.deepEqual(stage(), { name: 'learn', attempt: 0 });
});

test('stage: a lower pass mark applies at once', async () => {
  await gradedAssessment('assessment', 30);
  saveProgress({ ...getProgress(ID)!, passMark: 70 });
  assert.equal(stage()!.name, 'passed');
});

test('messages are tagged with the position and a successful advance stores the recap', async () => {
  learner('first');
  await gradedAssessment('assessment', 10);
  const rejected = advance(ID, { to: 'l3-none', recap });
  assert.equal(rejected.ok, false);
  assert.equal(readRecaps(ID).length, 0);                      // a rejected advance stores nothing
  assert.equal(advance(ID, { to: 'l2', recap: '  ' }).ok, false);   // a blank recap is refused
  assert.equal(advance(ID, { to: 'l2', recap }).ok, true);
  learner('second');
  assert.deepEqual(readMessages(ID).map((m) => [m.text, m.itemId]), [['first', 'l1'], ['my answer', 'l1'], ['second', 'l2']]);
  const [r] = readRecaps(ID);
  assert.deepEqual([r.itemId, r.text], ['l1', recap]);
});

test('advance blocked by the gate stores no recap', () => {
  assert.equal(advance(ID, { to: 'l2', recap }).ok, false);
  assert.equal(readRecaps(ID).length, 0);
});

test('log_correction stores the entry with position, run, course and time', () => {
  const r = logCorrection(ID, { concept: 'idempotency', learnerSaid: 'a queue delivers once', correction: 'at-least-once', cause: 'misconception' });
  assert.ok(r.ok, r.text);
  const [c] = readCorrections(ID);
  assert.deepEqual([c.itemId, c.enrollmentId, c.courseId, c.concept, c.learnerSaid, c.correction, c.cause],
    ['l1', ID, 'boiled-eggs', 'idempotency', 'a queue delivers once', 'at-least-once', 'misconception']);
  assert.ok(c.at);
  assert.equal(logCorrection(ID, { concept: 'x', learnerSaid: 'y', correction: 'z', cause: 'bored' }).ok, false);
  assert.equal(readCorrections(ID).length, 1);
});

test('log_correction from a thread records the thread\'s step; chat mode records none', () => {
  saveThread(ID, { id: 't1', itemId: 'l1', stepId: 's9', mode: 'ask', sessionId: null, at: new Date().toISOString() });
  const a = { concept: 'c', learnerSaid: 'y', correction: 'z', cause: 'slip' };
  assert.ok(logCorrection(ID, a, 't1').ok);
  assert.ok(logCorrection(ID, a).ok);
  assert.deepEqual(readCorrections(ID).map((c) => c.stepId), ['s9', undefined]);
});

test('correct_grade records the step of the graded rubric', async () => {
  const pub = publishRubric(ID, { gateId: 'l1', stepId: 's7', kind: 'practice', scenario: 's', items: rubric });
  const id = pub.text.match(/l1-a\d+/)![0];
  await sleep(); learner(); await sleep();
  assert.ok(grade(id, 20).ok);
  assert.ok(correctGrade(ID, { assessmentId: id, critical: false, reason: 'fair', items: [{ name: 'a', deductions: [] }, { name: 'b', deductions: [] }] }).ok);
  assert.equal(readCorrections(ID)[0].stepId, 's7');
});

test('correct_grade logs a tutor-error correction with the reason', async () => {
  const id = await gradedAssessment('assessment', 30);
  const r = correctGrade(ID, { assessmentId: id, critical: false, reason: 'the answer did cover it',
    items: [{ name: 'a', deductions: [] }, { name: 'b', deductions: [] }] });
  assert.ok(r.ok, r.text);
  const [c] = readCorrections(ID);
  assert.deepEqual([c.concept, c.cause, c.correction, c.itemId], ['grading', 'tutor-error', 'the answer did cover it', 'l1']);
});
