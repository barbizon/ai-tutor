import { execFile } from 'node:child_process';
import path from 'node:path';
import { dataDir } from './paths.ts';
import { MODELS } from './settings.ts';
import { readJson, writeJson } from './users.ts';

// What the claude CLI on this computer can do: installed, logged in, and which model aliases answer.
// Auth status is free; a model probe is one tiny real call, so probes only run when the admin asks.
export type Runner = (cmd: string, args: string[]) => Promise<{ code: number; out: string }>;
export type Auth = { loggedIn: boolean; authMethod: string | null; plan: string | null; loginExpiresAt: string | null; orgName: string | null; email: string | null };
export type Scan = { at: string; installed: boolean; version: string | null; auth: Auth | null; models: Record<string, boolean> | null; modelsAt: string | null };

const PROBE_TIMEOUT_MS = 90000;
const file = () => path.join(dataDir(), 'scan.json');

const realRunner: Runner = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: PROBE_TIMEOUT_MS, encoding: 'utf8' }, (err, stdout) => {
    resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: stdout });
  });
});

// no CLI in the fake-engine mode: a logged-in install where every model works
const fakeRunner: Runner = async (_cmd, args) => {
  if (args[0] === '--version') return { code: 0, out: '2.0.0 (Claude Code)\n' };
  if (args[0] === 'auth') {
    return { code: 0, out: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', loginExpiresAt: '2099-01-01T00:00:00Z', orgName: 'Fake Org', email: 'fake@example.com' }) };
  }
  return { code: 0, out: JSON.stringify({ is_error: false, result: 'OK' }) };
};

const defaultRunner = (): Runner => (process.env.AI_TUTOR_FAKE_ENGINE === '1' ? fakeRunner : realRunner);

export const readScan = (): Scan | null => readJson<Scan | null>(file(), null);

async function readAuth(run: Runner): Promise<Auth | null> {
  const r = await run('claude', ['auth', 'status']);
  try {
    const j = JSON.parse(r.out);
    return { loggedIn: j.loggedIn === true, authMethod: j.authMethod ?? null, plan: j.subscriptionType ?? null,
      loginExpiresAt: j.loginExpiresAt ?? null, orgName: j.orgName ?? null, email: j.email ?? null };
  } catch { return null; }
}

// one tiny isolated call: no settings, no MCP servers, no tools; a failed exit or an error result means "not available"
async function probe(run: Runner, model: string): Promise<boolean> {
  const r = await run('claude', ['-p', 'Reply with OK', '--model', model, '--output-format', 'json',
    '--setting-sources', '', '--disable-slash-commands', '--strict-mcp-config', '--tools', '']);
  if (r.code !== 0) return false;
  try { return JSON.parse(r.out).is_error !== true; } catch { return false; }
}

// installed + auth status, keeping the last model probes; withModels: every alias is tried too
export async function scan(withModels: boolean, run: Runner = defaultRunner()): Promise<Scan> {
  const version = await run('claude', ['--version']);
  const installed = version.code === 0;
  const auth = installed ? await readAuth(run) : null;
  let { models, modelsAt } = readScan() ?? { models: null, modelsAt: null };
  if (withModels && installed) {
    const results = await Promise.all(MODELS.map((m) => probe(run, m)));
    models = Object.fromEntries(MODELS.map((m, i) => [m, results[i]]));
    modelsAt = new Date().toISOString();
  }
  const out: Scan = { at: new Date().toISOString(), installed, version: installed ? version.out.trim() : null, auth, models, modelsAt };
  writeJson(file(), out);
  return out;
}

// the models the pickers offer: those the last scan found working; all of them when never probed (or none worked)
export function availableModels(s: Scan | null = readScan()): string[] {
  const ok = s?.models ? MODELS.filter((m) => s.models![m]) : [];
  return ok.length ? ok : MODELS;
}
