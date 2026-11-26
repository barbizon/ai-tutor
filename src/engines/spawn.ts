import { spawn } from 'node:child_process';
import readline from 'node:readline';
import type { EngineEvent } from './types.ts';

// Runs a CLI, feeds every stdout line through `parse`, and turns failures into an `error` event.
export function runCli(cmd: string, args: string[], cwd: string, parse: (line: string) => EngineEvent[],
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
