import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadCourse } from './courses.ts';
import {
  appendMessage, enrollmentDir, getProgress, getThread, listThreads, readMessages, saveProgress, saveThread,
} from './enrollment.ts';
import type { Message, Thread, ThreadMode } from './enrollment.ts';
import { getRunner } from './engines/index.ts';
import type { EngineEvent } from './engines/types.ts';
import { buildDrillPrompt, buildThreadPrompt, buildWeekPrompt } from './prompt.ts';
import { stepButtons } from './player.ts';
import { runGuarded } from './session.ts';
import { loadSteps } from './steps.ts';
import { getSettings } from './settings.ts';
import { recordUsage } from './usage.ts';

export function threadMessages(eid: string, tid: string): Message[] {
  return readMessages(eid).filter((m) => m.threadId === tid);
}

export function learnerCount(eid: string, tid: string): number {
  return threadMessages(eid, tid).filter((m) => m.role === 'learner').length;
}

// a variant and a week thread are one-shot (the AI writes, nobody replies); the others take learner messages for as long as the learner wants
const ONE_SHOT: Record<string, string> = { variant: 'Write the new scenario now.', week: 'Write the review now.' };

export function threadOpen(t: Thread): boolean {
  return !(t.mode in ONE_SHOT);
}

export function createThread(eid: string, a: { itemId: string; stepId?: string; mode: ThreadMode; assessmentId?: string; drillId?: string }): Thread {
  const t: Thread = { id: `t${listThreads(eid).length + 1}`, ...a, sessionId: null, at: new Date().toISOString() };
  saveThread(eid, t);
  return t;
}

// the tools each thread mode's rules call (every tool the MCP server registers is paid for in the prompt)
export const THREAD_TOOLS: Record<ThreadMode, string[]> = {
  ask: ['log_correction', 'park_question'],
  explain: ['log_correction', 'park_question'],
  reason: ['log_correction', 'park_question'],
  grade: ['record_grade', 'correct_grade', 'log_correction', 'park_question'],
  variant: [],
  week: [],
  drill: ['record_drill_grade'],
};

const SPEND_KIND = { ask: 'thread-ask', explain: 'thread-explain', reason: 'thread-reason', grade: 'grade', variant: 'variant', week: 'week', drill: 'drill' } as const;

// `variant`: the scenario of the current attempt, for the step block of the prompt
export function runThreadTurn(eid: string, tid: string, learnerText: string | null, variant: string | null,
                              onEvent: (e: EngineEvent) => void): Promise<void> {
  return runGuarded(eid, (signal) => doThreadTurn(eid, tid, learnerText, variant, onEvent, signal));
}

async function doThreadTurn(eid: string, tid: string, learnerText: string | null, variant: string | null,
                            onEvent: (e: EngineEvent) => void, signal: AbortSignal): Promise<void> {
  const start = getProgress(eid)!;
  const thread = getThread(eid, tid)!;
  const course = loadCourse(start.courseId);
  const item = course.items.find((i) => i.id === thread.itemId)!;
  const step = loadSteps(course, item)!.find((s) => s.id === thread.stepId);

  const before = threadMessages(eid, tid);
  // a resumed CLI session ignores a new system prompt, so when the context changed (a new grade, notes, rules, the answer key
  // after answering) the thread starts a fresh session with the new prompt and the conversation so far
  const systemPrompt = thread.mode === 'week' ? buildWeekPrompt(course, start, thread)
    : thread.mode === 'drill' ? buildDrillPrompt(course, start, thread) : buildThreadPrompt(course, start, thread, step!, variant, stepButtons(eid, thread.itemId, thread.stepId!, thread.mode));
  const promptHash = crypto.createHash('sha256').update(systemPrompt).digest('hex').slice(0, 16);
  if (thread.sessionId && thread.promptHash !== promptHash) thread.sessionId = null;
  let message: string;
  // a one-shot thread has no learner message: `learnerText` (a retry hint) is only what the AI is asked this time
  if (thread.mode in ONE_SHOT) {
    message = learnerText ?? ONE_SHOT[thread.mode];
  } else if (learnerText === null) {
    message = 'Write the new scenario now.';
  } else {
    message = learnerText;
    // a fresh session (the thread was stopped) has not seen the conversation so far
    if (!thread.sessionId && before.length) {
      message = `Conversation so far in this thread:\n${before.map((m) => `${m.role}: ${m.text}`).join('\n')}\n\n${message}`;
    }
    appendMessage(eid, { role: 'learner', text: learnerText, at: new Date().toISOString(), itemId: thread.itemId, threadId: tid });
  }

  const events: EngineEvent[] = [];
  let text = '';
  let error: string | null = null;
  let usage = { input: 0, written: 0, cached: 0, output: 0 };
  const model = thread.mode === 'grade' || thread.mode === 'drill' ? getSettings().gradingModel : getSettings().tutorModel;
  const result = await getRunner(start.engine)({
    enrollmentId: eid, threadId: tid, tools: THREAD_TOOLS[thread.mode], cwd: enrollmentDir(eid), systemPrompt, message,
    model, sessionId: thread.sessionId, signal,
    onEvent: (e) => {
      events.push(e);
      if (e.type === 'text') text += e.delta;
      if (e.type === 'error') error = e.message;
      if (e.type === 'usage') usage = { input: e.input, written: e.written, cached: e.cached, output: e.output };
      onEvent(e);
    },
  });

  recordUsage(start.userId, model, usage, { courseId: start.courseId, enrollmentId: eid, itemId: thread.itemId, kind: SPEND_KIND[thread.mode] });
  const now = new Date().toISOString();
  const tag = { itemId: thread.itemId, threadId: tid };
  if (signal.aborted) {
    if (text) appendMessage(eid, { role: 'tutor', text: text + ' …(stopped)', at: now, ...tag });
    saveThread(eid, { ...thread, sessionId: null });
    return;
  }
  if (text) appendMessage(eid, { role: 'tutor', text, at: now, ...tag });
  if (!result.ok) appendMessage(eid, { role: 'system', text: error ?? 'The tutor engine failed.', at: now, ...tag });
  if (result.sessionId) {
    const dir = path.join(enrollmentDir(eid), 'transcripts');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `${result.sessionId}.jsonl`), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
    saveThread(eid, result.ok ? { ...thread, sessionId: result.sessionId, promptHash } : thread);
  }

  // the MCP server may have changed progress.json during the turn, so re-read it
  const p = getProgress(eid)!;
  p.lastActivityAt = now;
  if (result.ok) {
    p.tokens = {
      input: p.tokens.input + usage.input + usage.written, cached: (p.tokens.cached ?? 0) + usage.cached, output: p.tokens.output + usage.output,
    };
  }
  saveProgress(p);
}
