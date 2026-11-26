import fs from 'node:fs';
import path from 'node:path';
import { loadCourse } from './courses.ts';
import { appendMessage, enrollmentDir, getProgress, saveProgress } from './enrollment.ts';
import { getRunner } from './engines/index.ts';
import type { EngineEvent } from './engines/types.ts';
import { buildSystemPrompt, buildTurnMessage } from './prompt.ts';

export const FRESH_AFTER_TURNS = 30;
export const FRESH_AFTER_IDLE_MS = 3 * 60 * 60 * 1000;

const busy = new Set<string>();
const running = new Map<string, { abort: AbortController; done: Promise<void> }>();

export function isBusy(courseId: string): boolean {
  return busy.has(courseId);
}

// Kills the running turn (if any) and forgets the CLI session, so the next visit starts fresh from the digest.
export async function stopTurn(courseId: string): Promise<void> {
  const r = running.get(courseId);
  if (r) {
    r.abort.abort();
    await r.done;
  }
  const p = getProgress(courseId);
  if (p) saveProgress({ ...p, session: null });
}

export function runTurn(courseId: string, learnerText: string | null, onEvent: (e: EngineEvent) => void): Promise<void> {
  const abort = new AbortController();
  busy.add(courseId);
  const entry = { abort, done: Promise.resolve() };
  running.set(courseId, entry);
  const turn = doTurn(courseId, learnerText, onEvent, abort.signal);
  entry.done = turn.catch(() => {});
  return turn;
}

async function doTurn(courseId: string, learnerText: string | null, onEvent: (e: EngineEvent) => void, signal: AbortSignal): Promise<void> {
  try {
    const course = loadCourse(courseId);
    const start = getProgress(courseId);
    if (!start) throw new Error(`not enrolled in ${courseId}`);

    const idle = Date.now() - Date.parse(start.lastActivityAt) > FRESH_AFTER_IDLE_MS;
    const s = start.session;
    const fresh = !s || s.engine !== start.engine || s.turns >= FRESH_AFTER_TURNS || idle;
    const forPrompt = fresh ? { ...start, session: null } : start;

    const systemPrompt = buildSystemPrompt(course, start);
    const message = buildTurnMessage(courseId, learnerText, forPrompt);
    if (learnerText !== null) appendMessage(courseId, { role: 'learner', text: learnerText, at: new Date().toISOString() });

    const events: EngineEvent[] = [];
    let text = '';
    let error: string | null = null;
    let usage = { input: 0, output: 0 };
    const result = await getRunner(start.engine)({
      courseId, cwd: enrollmentDir(courseId), systemPrompt, message, model: start.model,
      sessionId: fresh ? null : s!.id, signal,
      onEvent: (e) => {
        events.push(e);
        if (e.type === 'text') text += e.delta;
        if (e.type === 'error') error = e.message;
        if (e.type === 'usage') usage = { input: e.input, output: e.output };
        onEvent(e);
      },
    });

    const now = new Date().toISOString();
    if (signal.aborted) {
      if (text) appendMessage(courseId, { role: 'tutor', text: text + ' …(stopped)', at: now });
      return;
    }
    if (text) appendMessage(courseId, { role: 'tutor', text, at: now });
    if (!result.ok) appendMessage(courseId, { role: 'system', text: error ?? 'The tutor engine failed.', at: now });
    if (result.sessionId) {
      const dir = path.join(enrollmentDir(courseId), 'transcripts');
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, `${result.sessionId}.jsonl`), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
    }

    // the MCP server may have changed progress.json during the turn, so re-read it
    const p = getProgress(courseId)!;
    p.lastActivityAt = now;
    if (result.ok && result.sessionId) {
      p.session = { engine: start.engine, id: result.sessionId, turns: fresh ? 1 : s!.turns + 1, passMarkSeen: start.passMark };
      p.tokens = { input: p.tokens.input + usage.input, output: p.tokens.output + usage.output };
    }
    saveProgress(p);
  } finally {
    busy.delete(courseId);
    running.delete(courseId);
  }
}
