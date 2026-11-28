import fs from 'node:fs';
import path from 'node:path';
import { loadCourse } from './courses.ts';
import { appendMessage, enrollmentDir, getProgress, readAttempts, saveProgress } from './enrollment.ts';
import { getRunner } from './engines/index.ts';
import type { EngineEvent } from './engines/types.ts';
import { buildSystemPrompt, buildTurnMessage, stateBlock } from './prompt.ts';
import { getSettings } from './settings.ts';
import { recordUsage } from './usage.ts';
import { stageOf } from './tools.ts';

// a resumed session carries its whole history; past this many input tokens a fresh one built from the digest is cheaper
export const FRESH_AFTER_CONTEXT_TOKENS = 25000;
export const FRESH_AFTER_IDLE_MS = 60 * 60 * 1000;

const busy = new Set<string>();
const running = new Map<string, { abort: AbortController; done: Promise<void> }>();

export function isBusy(eid: string): boolean {
  return busy.has(eid);
}

// Aborts the guarded run with this id (if any) and waits for it to end.
export async function abortRun(id: string): Promise<void> {
  const r = running.get(id);
  if (r) {
    r.abort.abort();
    await r.done;
  }
}

// Kills the running turn (if any) and forgets the CLI session, so the next visit starts fresh from the digest.
export async function stopTurn(eid: string): Promise<void> {
  await abortRun(eid);
  const p = getProgress(eid);
  if (p) saveProgress({ ...p, session: null });
}

// Runs `work` as the enrollment's one running turn: busy while it runs, and stopTurn can abort it.
export function runGuarded(eid: string, work: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const abort = new AbortController();
  busy.add(eid);
  const entry = { abort, done: Promise.resolve() };
  running.set(eid, entry);
  const job = work(abort.signal).finally(() => { busy.delete(eid); running.delete(eid); });
  entry.done = job.catch(() => {});
  return job;
}

export function runTurn(eid: string, learnerText: string | null, onEvent: (e: EngineEvent) => void): Promise<void> {
  return runGuarded(eid, (signal) => doTurn(eid, learnerText, onEvent, signal));
}

async function doTurn(eid: string, learnerText: string | null, onEvent: (e: EngineEvent) => void, signal: AbortSignal): Promise<void> {
  const start = getProgress(eid);
  if (!start) throw new Error(`no enrollment ${eid}`);
  const course = loadCourse(start.courseId);

  const idle = Date.now() - Date.parse(start.lastActivityAt) > FRESH_AFTER_IDLE_MS;
  const s = start.session;
  const fresh = !s || s.engine !== start.engine || s.context > FRESH_AFTER_CONTEXT_TOKENS
    || s.position !== start.position || idle;   // the session's system prompt holds the lesson it started at
  const forPrompt = fresh ? { ...start, session: null } : start;

  // the system prompt stays as the session started, so the CLI reuses it from the prompt cache;
  // a resumed session gets the state in the message, and only when it changed since the last turn
  const promptFile = path.join(enrollmentDir(eid), 'session-prompt.md');
  const stateFile = path.join(enrollmentDir(eid), 'session-state.md');
  const state = stateBlock(course, start);
  const kept = fresh || !fs.existsSync(promptFile) ? null : fs.readFileSync(promptFile, 'utf8');
  const systemPrompt = kept ?? buildSystemPrompt(course, start);
  if (!kept) fs.writeFileSync(promptFile, systemPrompt);
  const stateChanged = kept !== null && (!fs.existsSync(stateFile) || fs.readFileSync(stateFile, 'utf8') !== state);
  fs.writeFileSync(stateFile, state);
  const message = (stateChanged ? `[State update]\n${state}\n\n` : '') + buildTurnMessage(eid, learnerText, forPrompt);
  if (learnerText !== null) appendMessage(eid, { role: 'learner', text: learnerText, at: new Date().toISOString() });

  const events: EngineEvent[] = [];
  let text = '';
  let error: string | null = null;
  let usage = { input: 0, written: 0, cached: 0, output: 0, context: 0 };
  const model = stageOf(course, start, readAttempts(eid))?.name === 'exercise' ? getSettings().gradingModel : getSettings().tutorModel;
  const result = await getRunner(start.engine)({
    enrollmentId: eid, cwd: enrollmentDir(eid), systemPrompt, message, model,
    sessionId: fresh ? null : s!.id, signal,
    onEvent: (e) => {
      events.push(e);
      if (e.type === 'text') text += e.delta;
      if (e.type === 'error') error = e.message;
      if (e.type === 'usage') usage = { input: e.input, written: e.written, cached: e.cached, output: e.output, context: e.context ?? e.input + e.written + e.cached };
      onEvent(e);
    },
  });

  recordUsage(start.userId, model, usage, { courseId: start.courseId, enrollmentId: eid, itemId: start.position, kind: 'tutor' });
  const now = new Date().toISOString();
  if (signal.aborted) {
    if (text) appendMessage(eid, { role: 'tutor', text: text + ' …(stopped)', at: now });
    return;
  }
  if (text) appendMessage(eid, { role: 'tutor', text, at: now });
  if (!result.ok) appendMessage(eid, { role: 'system', text: error ?? 'The tutor engine failed.', at: now });
  if (result.sessionId) {
    const dir = path.join(enrollmentDir(eid), 'transcripts');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `${result.sessionId}.jsonl`), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  }

  // the MCP server may have changed progress.json during the turn, so re-read it
  const p = getProgress(eid)!;
  p.lastActivityAt = now;
  if (result.ok && result.sessionId) {
    p.session = {
      engine: start.engine, id: result.sessionId, turns: fresh ? 1 : s!.turns + 1, passMarkSeen: start.passMark,
      position: fresh ? start.position : s!.position, context: usage.context,
    };
    p.tokens = {
      input: p.tokens.input + usage.input + usage.written, cached: (p.tokens.cached ?? 0) + usage.cached, output: p.tokens.output + usage.output,
    };
  }
  saveProgress(p);
}
