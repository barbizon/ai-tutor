import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseSlot, takeSlot } from '../src/engines/spawn.ts';

test('at most AI_TUTOR_MAX_RUNS CLIs run at once; the next waits, a stopped waiter leaves the line', async () => {
  process.env.AI_TUTOR_MAX_RUNS = '2';
  const live = new AbortController().signal;
  assert.equal(await takeSlot(live), true);
  assert.equal(await takeSlot(live), true);
  const stopped = new AbortController();
  const gaveUp = takeSlot(stopped.signal);
  let third = false;
  const next = takeSlot(live).then((ok) => { third = ok; });
  stopped.abort();
  assert.equal(await gaveUp, false);
  await new Promise((r) => setImmediate(r));
  assert.equal(third, false);
  releaseSlot();
  await next;
  assert.equal(third, true);
  releaseSlot(); releaseSlot();
  delete process.env.AI_TUTOR_MAX_RUNS;
});
