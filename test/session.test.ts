import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCourse } from '../src/courses.ts';
import { appendNote, createEnrollment, getProgress, readMessages, saveProgress } from '../src/enrollment.ts';
import { FRESH_AFTER_CONTEXT_TOKENS, isBusy, runTurn, stopTurn } from '../src/session.ts';
import type { EngineEvent } from '../src/engines/types.ts';
import { fakeInputs } from '../src/engines/fake.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let ID: string;
const noop = () => {};

beforeEach(() => {
  process.env.AI_TUTOR_FAKE_ENGINE = '1';
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  ID = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet').id;
});

test('first turn creates a session and stores the tutor message', async () => {
  await runTurn(ID, null, noop);
  const p = getProgress(ID)!;
  assert.equal(p.session!.id, 'fake-1');
  assert.equal(p.session!.turns, 1);
  assert.deepEqual(p.tokens, { input: 10, cached: 0, output: 5 });
  assert.equal(p.session!.position, 'l1');
  assert.equal(p.session!.context, 10);
  const msgs = readMessages(ID);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].role, 'tutor');
});

test('a resumed session keeps its system prompt; a changed state goes in the message, only when it changed', async () => {
  await runTurn(ID, null, noop);
  await runTurn(ID, 'one', noop);
  appendNote(ID, 'knows: boiling point');
  await runTurn(ID, 'two', noop);
  const [first, second, third] = fakeInputs.slice(-3);
  assert.equal(second.systemPrompt, first.systemPrompt);
  assert.equal(third.systemPrompt, first.systemPrompt);
  assert.doesNotMatch(second.message, /State update/);
  assert.match(third.message, /^\[State update\]\n# Current state[\s\S]*knows: boiling point[\s\S]*\n\ntwo$/);
});

test('later turns resume the session and store the learner message', async () => {
  await runTurn(ID, null, noop);
  await runTurn(ID, 'hello', noop);
  assert.equal(getProgress(ID)!.session!.turns, 2);
  assert.deepEqual(readMessages(ID).map((m) => m.role), ['tutor', 'learner', 'tutor']);
});

test('after a long idle the next turn starts a fresh session', async () => {
  await runTurn(ID, null, noop);
  await runTurn(ID, 'again', noop);
  const p = getProgress(ID)!;
  p.lastActivityAt = new Date(Date.now() - 4 * 3600 * 1000).toISOString();
  saveProgress(p);
  await runTurn(ID, 'back', noop);
  assert.equal(getProgress(ID)!.session!.turns, 1);
});

test('a changed pass mark is announced to the tutor on the next turn', async () => {
  await runTurn(ID, null, noop);
  const p = getProgress(ID)!;
  p.passMark = 95;
  saveProgress(p);
  await runTurn(ID, 'hi', noop);
  assert.match(readMessages(ID).at(-1)!.text, /\[Pass mark changed to 95\.\] hi/);
  await runTurn(ID, 'hi', noop);
  assert.doesNotMatch(readMessages(ID).at(-1)!.text, /Pass mark changed/);
});

test('busy during a turn; cleared after a failing turn, session untouched', async () => {
  await runTurn(ID, null, noop);
  let busyDuring = false;
  await runTurn(ID, 'please FAIL', (e: EngineEvent) => { if (e.type === 'error') busyDuring = isBusy(ID); });
  assert.equal(busyDuring, true);
  assert.equal(isBusy(ID), false);
  assert.equal(getProgress(ID)!.session!.turns, 1);
  assert.equal(readMessages(ID).at(-1)!.role, 'system');
});

test('stop during a turn kills it, saves the partial text as stopped, clears busy, nulls the session', async () => {
  await runTurn(ID, null, noop);
  assert.ok(getProgress(ID)!.session);
  const turn = runTurn(ID, 'SLOW one', noop);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(isBusy(ID), true);
  await stopTurn(ID);
  await turn;
  assert.equal(isBusy(ID), false);
  const last = readMessages(ID).at(-1)!;
  assert.equal(last.role, 'tutor');
  assert.match(last.text, / …\(stopped\)$/);
  assert.equal(getProgress(ID)!.session, null);
});

test('stop with nothing running just nulls the session', async () => {
  await runTurn(ID, null, noop);
  const before = readMessages(ID).length;
  await stopTurn(ID);
  assert.equal(getProgress(ID)!.session, null);
  assert.equal(readMessages(ID).length, before);
});

test('the next turn after a stop is fresh, without a resume id', async () => {
  await runTurn(ID, null, noop);
  await stopTurn(ID);
  await runTurn(ID, 'again', noop);
  assert.equal(getProgress(ID)!.session!.turns, 1);
});

test('old progress without cached tokens keeps counting', async () => {
  const p = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet');
  saveProgress({ ...p, tokens: { input: 7, output: 3 } });
  await runTurn(p.id, null, noop);
  assert.deepEqual(getProgress(p.id)!.tokens, { input: 17, cached: 0, output: 8 });
});

test('a new position starts a fresh session', async () => {
  await runTurn(ID, null, noop);
  await runTurn(ID, 'again', noop);
  assert.equal(getProgress(ID)!.session!.turns, 2);
  const p = getProgress(ID)!;
  saveProgress({ ...p, position: 'l2' });
  await runTurn(ID, 'next', noop);
  const after = getProgress(ID)!.session!;
  assert.equal(after.turns, 1);
  assert.equal(after.position, 'l2');
  await runTurn(ID, 'more', noop);
  assert.equal(getProgress(ID)!.session!.turns, 2);
});

test('a session whose context passed the cap starts fresh', async () => {
  await runTurn(ID, null, noop);
  const p = getProgress(ID)!;
  saveProgress({ ...p, session: { ...p.session!, context: FRESH_AFTER_CONTEXT_TOKENS } });
  await runTurn(ID, 'at the cap', noop);
  assert.equal(getProgress(ID)!.session!.turns, 2);          // not over the cap: resumed
  const q = getProgress(ID)!;
  saveProgress({ ...q, session: { ...q.session!, context: FRESH_AFTER_CONTEXT_TOKENS + 1 } });
  await runTurn(ID, 'over the cap', noop);
  assert.equal(getProgress(ID)!.session!.turns, 1);
});
