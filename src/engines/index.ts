import type { Engine } from '../enrollment.ts';
import { runClaude } from './claude.ts';
import { runCodex } from './codex.ts';
import { runFake } from './fake.ts';
import type { EngineRunner } from './types.ts';

export function getRunner(engine: Engine): EngineRunner {
  if (process.env.AI_TUTOR_FAKE_ENGINE === '1') return runFake;
  return engine === 'codex' ? runCodex : runClaude;
}
