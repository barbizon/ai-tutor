import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.ts';
import { getSettings } from './settings.ts';
import { getUser } from './users.ts';
import type { User } from './users.ts';

// one line per AI turn: new (uncached) input tokens and output tokens; cached tokens are not counted
const file = () => path.join(dataDir(), 'usage.jsonl');

export function recordUsage(userId: string | undefined, u: { input: number; output: number }): void {
  if (!userId) return;
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.appendFileSync(file(), JSON.stringify({ userId, at: new Date().toISOString(), input: u.input, output: u.output }) + '\n');
}

// calendar month, UTC
export function usedThisMonth(userId: string): number {
  if (!fs.existsSync(file())) return 0;
  const month = new Date().toISOString().slice(0, 7);
  let used = 0;
  for (const line of fs.readFileSync(file(), 'utf8').split('\n')) {
    if (!line) continue;
    const r = JSON.parse(line);
    if (r.userId === userId && r.at.startsWith(month)) used += r.input + r.output;
  }
  return used;
}

// null = unlimited (admins)
export const allowanceOf = (u: User): number | null => u.role === 'admin' ? null : u.tokenAllowance ?? getSettings().monthlyTokens;

export const tokensOf = (u: User) => ({ used: usedThisMonth(u.id), allowance: allowanceOf(u) });

export function outOfTokens(u: User): boolean {
  const { used, allowance } = tokensOf(u);
  return allowance !== null && used >= allowance;
}

// throws 402 before an AI turn starts when the user has used up their month
export function needTokens(userId: string | undefined): void {
  const u = getUser(userId);
  if (u && outOfTokens(u)) throw Object.assign(new Error('no-tokens'), { status: 402 });
}
