import type { EngineRunner } from './types.ts';

export const runFake: EngineRunner = async (o) => {
  o.onEvent({ type: 'session', id: 'fake-1' });
  if (o.message.includes('FAIL')) {
    o.onEvent({ type: 'error', message: 'fake engine failure' });
    return { ok: false, sessionId: o.sessionId };
  }
  if (o.message.includes('SLOW')) await new Promise((r) => setTimeout(r, 300));
  const reply = `(fake tutor) you said: ${o.message.slice(-60)}`;
  const third = Math.ceil(reply.length / 3);
  for (let i = 0; i < 3; i++) o.onEvent({ type: 'text', delta: reply.slice(i * third, (i + 1) * third) });
  o.onEvent({ type: 'usage', input: 10, output: 5 });
  return { ok: true, sessionId: 'fake-1' };
};
