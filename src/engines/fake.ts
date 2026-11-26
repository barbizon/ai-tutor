import { readAttempts } from '../enrollment.ts';
import { recordGrade } from '../tools.ts';
import type { EngineRunner, TurnOptions } from './types.ts';

// Stands in for the tutor's record_grade call in a grade thread: "SCORE=n" in the message sets the total (default 100),
// "CRITICAL" marks a critical misconception. Deductions go on the rubric items in order, never beyond an item's maximum.
function fakeGrade(o: TurnOptions): void {
  const id = o.systemPrompt.match(/^Assessment id: (\S+)/m)?.[1];
  const rubric = readAttempts(o.enrollmentId).find((a) => a.type === 'rubric' && a.assessmentId === id);
  if (!id || rubric?.type !== 'rubric') return;
  let left = 100 - Number(o.message.match(/SCORE=(\d+)/)?.[1] ?? 100);
  const items = rubric.items.map((i) => {
    const points = Math.min(left, i.max);
    left -= points;
    return { name: i.name, deductions: points ? [{ reason: 'fake deduction', points }] : [] };
  });
  recordGrade(o.enrollmentId, { assessmentId: id, items, critical: o.message.includes('CRITICAL'), feedback: 'fake feedback' });
}

export const runFake: EngineRunner = async (o) => {
  o.onEvent({ type: 'session', id: 'fake-1' });
  if (o.message.includes('FAIL')) {
    o.onEvent({ type: 'error', message: 'fake engine failure' });
    return { ok: false, sessionId: o.sessionId };
  }
  fakeGrade(o);
  const reply = `(fake tutor) you said: ${o.message.includes('ECHO') ? o.message : o.message.slice(-60)}\n\n[[choices: Continue | Show me an example first | I have a question]]`;
  const third = Math.ceil(reply.length / 3);
  for (let i = 0; i < 3; i++) {
    // SLOW pauses after the first chunk so a test can stop the turn mid-stream
    if (i === 1 && o.message.includes('SLOW')) {
      await new Promise((r) => { setTimeout(r, 300); o.signal.addEventListener('abort', r, { once: true }); });
      if (o.signal.aborted) return { ok: false, sessionId: o.sessionId };
    }
    o.onEvent({ type: 'text', delta: reply.slice(i * third, (i + 1) * third) });
  }
  o.onEvent({ type: 'usage', input: 10, cached: 0, output: 5 });
  return { ok: true, sessionId: 'fake-1' };
};
