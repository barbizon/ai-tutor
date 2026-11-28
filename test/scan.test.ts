import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-scan-'));
process.env.AI_TUTOR_DATA = path.join(tmp, 'data');
process.env.AI_TUTOR_COURSES = path.join(tmp, 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
fs.mkdirSync(process.env.AI_TUTOR_COURSES, { recursive: true });

const { createServer } = await import('../src/server.ts');
const { availableModels, readScan, scan } = await import('../src/scan.ts');
const { signIn } = await import('../src/users.ts');
type Runner = import('../src/scan.ts').Runner;

const auth = { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', loginExpiresAt: '2030-01-01T00:00:00Z', orgName: 'Org', email: 'a@b.c' };

// a CLI where only the listed models answer
const cli = (works: string[], a: object = auth): Runner => async (_cmd, args) => {
  if (args[0] === '--version') return { code: 0, out: '2.1.0 (Claude Code)\n' };
  if (args[0] === 'auth') return { code: 0, out: JSON.stringify(a) };
  const model = args[args.indexOf('--model') + 1];
  return works.includes(model) ? { code: 0, out: '{"is_error":false,"result":"OK"}' } : { code: 1, out: '' };
};

test('a scan reads the CLI version, the login and which models answer, and saves it', async () => {
  const s = await scan(true, cli(['haiku', 'sonnet']));
  assert.equal(s.installed, true);
  assert.equal(s.version, '2.1.0 (Claude Code)');
  assert.deepEqual(s.auth, { loggedIn: true, authMethod: 'claude.ai', plan: 'max', loginExpiresAt: '2030-01-01T00:00:00Z', orgName: 'Org', email: 'a@b.c' });
  assert.deepEqual(s.models, { haiku: true, sonnet: true, opus: false });
  assert.deepEqual(readScan(), s);
  assert.deepEqual(availableModels(), ['haiku', 'sonnet']);
});

test('a probe that exits fine but reports an error result counts as not available', async () => {
  const run: Runner = async (_c, args) => args[0] === '--version' ? { code: 0, out: 'x' }
    : args[0] === 'auth' ? { code: 0, out: '{}' } : { code: 0, out: '{"is_error":true}' };
  assert.deepEqual((await scan(true, run)).models, { haiku: false, sonnet: false, opus: false });
});

test('a start-up scan reads the login only and keeps the last model probes', async () => {
  await scan(true, cli(['opus']));
  const s = await scan(false, cli([], { ...auth, loggedIn: false }));
  assert.equal(s.auth?.loggedIn, false);
  assert.deepEqual(s.models, { haiku: false, sonnet: false, opus: true });
});

test('no CLI installed: no login, no models probed, all models stay offered', async () => {
  fs.rmSync(path.join(process.env.AI_TUTOR_DATA!, 'scan.json'));
  const s = await scan(true, async () => ({ code: 1, out: '' }));
  assert.equal(s.installed, false);
  assert.equal(s.auth, null);
  assert.equal(s.models, null);
  assert.deepEqual(availableModels(), ['haiku', 'sonnet', 'opus']);
});

test('when no model works the pickers still offer all of them', () => {
  assert.deepEqual(availableModels({ at: '', installed: true, version: '', auth: null, models: { haiku: false, sonnet: false, opus: false }, modelsAt: '' }), ['haiku', 'sonnet', 'opus']);
});

let server: http.Server;
let base: string;
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

test('the scan routes are admin only, and Re-scan returns the models offered', async () => {
  const admin = signIn('Admin', 'admin@example.com');
  const other = signIn('Other', 'other@example.com');
  const call = (who: string, method: string) => fetch(`${base}/api/admin/scan`, { method, headers: { cookie: `ai_tutor_user=${who}` } });
  assert.equal((await call(other.id, 'GET')).status, 403);
  assert.equal((await call(other.id, 'POST')).status, 403);
  const res = await (await call(admin.id, 'POST')).json() as any;
  assert.equal(res.installed, true);
  assert.deepEqual(res.available, ['haiku', 'sonnet', 'opus']);
  assert.equal(((await (await call(admin.id, 'GET')).json()) as any).auth.loggedIn, true);
});
