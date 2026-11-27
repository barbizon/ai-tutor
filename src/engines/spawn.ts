import { spawn } from 'node:child_process';
import readline from 'node:readline';
import type { EngineEvent } from './types.ts';

// At most AI_TUTOR_MAX_RUNS CLI processes run at once (default 8); the rest wait their turn in order.
const maxRuns = () => Number(process.env.AI_TUTOR_MAX_RUNS) || 8;
let running = 0;
const waiting: (() => void)[] = [];

// resolves true once a slot is taken, false when the turn is stopped while still waiting
export function takeSlot(signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (running < maxRuns()) { running++; return Promise.resolve(true); }
  return new Promise((resolve) => {
    const go = () => { signal.removeEventListener('abort', drop); running++; resolve(true); };
    const drop = () => { waiting.splice(waiting.indexOf(go), 1); resolve(false); };
    waiting.push(go);
    signal.addEventListener('abort', drop, { once: true });
  });
}

export function releaseSlot(): void {
  running--;
  waiting.shift()?.();
}

// Runs a CLI once a slot is free, feeds every stdout line through `parse`, and turns failures into an `error` event.
export async function runCli(cmd: string, args: string[], cwd: string, parse: (line: string) => EngineEvent[],
                             onEvent: (e: EngineEvent) => void, signal: AbortSignal): Promise<boolean> {
  if (!await takeSlot(signal)) return false;
  try { return await spawnCli(cmd, args, cwd, parse, onEvent, signal); } finally { releaseSlot(); }
}

function spawnCli(cmd: string, args: string[], cwd: string, parse: (line: string) => EngineEvent[],
                  onEvent: (e: EngineEvent) => void, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    let failed = false;
    const emit = (e: EngineEvent) => {
      if (e.type === 'error') failed = true;
      onEvent(e);
    };
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], signal });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    readline.createInterface({ input: child.stdout }).on('line', (line) => parse(line).forEach(emit));
    child.on('error', (err: NodeJS.ErrnoException) => {
      if (signal.aborted) return resolve(false);     // killed on purpose, not a failure
      emit({ type: 'error', message: err.code === 'ENOENT' ? `${cmd} CLI not found` : err.message });
      resolve(false);
    });
    child.on('close', (code) => {
      if (signal.aborted) return resolve(false);
      if (code !== 0 && !failed) {
        const tail = stderr.trim().split('\n').slice(-3).join(' ');
        emit({ type: 'error', message: `${cmd} exited with code ${code}${tail ? `: ${tail}` : ''}` });
      }
      resolve(!failed);
    });
  });
}
