import type { EngineRunner } from './types.ts';

export const runFake: EngineRunner = async (o) => {
  o.onEvent({ type: 'session', id: 'fake-1' });
  if (o.message.includes('FAIL')) {
    o.onEvent({ type: 'error', message: 'fake engine failure' });
    return { ok: false, sessionId: o.sessionId };
  }
  const reply = `(fake tutor) you said: ${o.message.slice(-60)}\n\n[[choices: Continue | Show me an example first | I have a question]]`;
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
