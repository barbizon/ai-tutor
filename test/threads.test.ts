import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import { appendAttempt, appendNote, createEnrollment, getProgress, getThread, readAttempts, readMessages } from '../src/enrollment.ts';
import { buildThreadPrompt } from '../src/prompt.ts';
import { loadSteps } from '../src/steps.ts';
import { createThread, learnerCount, runThreadTurn, threadMessages, threadOpen } from '../src/threads.ts';
import { isBusy, stopTurn } from '../src/session.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let ID: string;
const noop = () => {};
const course = () => loadCourse('steps-demo');

beforeEach(() => {
  process.env.AI_TUTOR_FAKE_ENGINE = '1';
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  ID = createEnrollment(course(), 90, 'claude', 'sonnet').id;
});

test('a thread prompt holds the thread rules, the step with its tutor notes and the key terms, but no outline', () => {
  appendNote(ID, 'knows: Backlog');
  const step = loadSteps(course(), course().items[0])!.find((s) => s.id === 's7')!;
  const thread = { id: 't1', itemId: 'l1', stepId: 's7', mode: 'grade' as const, assessmentId: 'l1-a1', sessionId: null, at: '' };
  const prompt = buildThreadPrompt(course(), getProgress(ID)!, thread, step, 'A call centre scenario');
  assert.match(prompt, /## Threads/);
  assert.match(prompt, /## Grading/);
  assert.doesNotMatch(prompt, /## Teaching loop/);
  assert.doesNotMatch(prompt, /Course outline/);
  assert.match(prompt, /^Category: Testing$/m);
  assert.match(prompt, /^Assessment id: l1-a1$/m);
  assert.match(prompt, /Scenario for this attempt: A call centre scenario/);
  assert.match(prompt, /Critical: confusing a rate with a total\./);
  assert.match(prompt, /- \*\*Throughput\*\*: work finished per unit of time/);
  assert.match(prompt, /Known terms: backlog/);
  assert.doesNotMatch(prompt, /Walk through a queue/);       // lesson body outside Key terms stays out
});

test('an ask thread gets no answer key or tutor notes until the learner has answered', () => {
  const steps = loadSteps(course(), course().items[0])!;
  const ask = (stepId: string) => ({ id: 't1', itemId: 'l1', stepId, mode: 'ask' as const, sessionId: null, at: '' });
  const choice = steps.find((s) => s.id === 's4')!;
  assert.doesNotMatch(buildThreadPrompt(course(), getProgress(ID)!, ask('s4'), choice, null), /Correct answer/);
  assert.doesNotMatch(buildThreadPrompt(course(), getProgress(ID)!, ask('s7'), steps.find((s) => s.id === 's7')!, null), /Tutor-only notes/);
  appendAttempt(ID, { type: 'step', itemId: 'l1', stepId: 's4', answer: 'A', correct: false, at: new Date().toISOString() });
  assert.match(buildThreadPrompt(course(), getProgress(ID)!, ask('s4'), choice, null), /Correct answer: B/);
});

test('a thread turn stores both messages tagged with the thread and resumes its own session', async () => {
  const t = createThread(ID, { itemId: 'l1', stepId: 's1', mode: 'ask' });
  await runThreadTurn(ID, t.id, 'what is it?', null, noop);
  assert.deepEqual(threadMessages(ID, t.id).map((m) => [m.role, m.itemId]), [['learner', 'l1'], ['tutor', 'l1']]);
  assert.equal(getThread(ID, t.id)!.sessionId, 'fake-1');
  assert.equal(getProgress(ID)!.session, null);                      // the chat session is not touched
  assert.deepEqual(getProgress(ID)!.tokens, { input: 10, cached: 0, output: 5 });
  assert.equal(isBusy(ID), false);
});

test('an ask thread stays open however many messages the learner sends; a variant thread is closed', async () => {
  const t = createThread(ID, { itemId: 'l1', stepId: 's1', mode: 'ask' });
  for (let i = 0; i < 5; i++) await runThreadTurn(ID, t.id, `q${i}`, null, noop);
  assert.equal(learnerCount(ID, t.id), 5);
  assert.equal(threadOpen(getThread(ID, t.id)!), true);
  const v = createThread(ID, { itemId: 'l1', stepId: 's1', mode: 'variant' });
  assert.equal(threadOpen(v), false);
});

test('a stopped thread turn forgets its session; the next turn gets the transcript so far', async () => {
  const t = createThread(ID, { itemId: 'l1', stepId: 's1', mode: 'ask' });
  await runThreadTurn(ID, t.id, 'first', null, noop);
  const slow = runThreadTurn(ID, t.id, 'SLOW second', null, noop);
  await new Promise((r) => setTimeout(r, 50));
  await stopTurn(ID);
  await slow;
  assert.equal(getThread(ID, t.id)!.sessionId, null);
  await runThreadTurn(ID, t.id, 'third', null, noop);
  assert.equal(learnerCount(ID, t.id), 3);
  assert.equal(readAttempts(ID).length, 0);
});

test('after a stop the next turn carries the conversation so far', async () => {
  const t = createThread(ID, { itemId: 'l1', stepId: 's1', mode: 'ask' });
  await runThreadTurn(ID, t.id, 'first', null, noop);
  const slow = runThreadTurn(ID, t.id, 'SLOW second', null, noop);
  await new Promise((r) => setTimeout(r, 50));
  await stopTurn(ID);
  await slow;
  await runThreadTurn(ID, t.id, 'ECHO third', null, noop);
  const last = threadMessages(ID, t.id).filter((m) => m.role === 'tutor').at(-1)!.text;
  assert.match(last, /Conversation so far in this thread:\nlearner: first\ntutor: /);
  assert.match(last, /learner: SLOW second/);
});
