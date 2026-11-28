import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.ts';
import { chargeTurn } from './credits.ts';
import type { Tokens } from './credits.ts';
import { getUser } from './users.ts';

// the one place every finished AI turn goes through: logged in usage.jsonl (new input, cache writes, cache reads,
// output, the model) and charged in credits to the paying wallet
const file = () => path.join(dataDir(), 'usage.jsonl');

export function recordUsage(userId: string | undefined, model: string, u: Tokens): void {
  const user = getUser(userId);
  if (!user) return;
  const credits = chargeTurn(user, model, u);
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.appendFileSync(file(), JSON.stringify({ userId, at: new Date().toISOString(), model, input: u.input, written: u.written, cached: u.cached, output: u.output, credits }) + '\n');
}
