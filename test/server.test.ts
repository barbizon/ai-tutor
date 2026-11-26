import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { createServer } from '../src/server.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

let server: http.Server;
let base: string;

before(async () => {
  process.env.AI_TUTOR_FAKE_ENGINE = '1';
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => { server.close(); });

const post = (url: string, body: unknown) => fetch(base + url, { method: 'POST', body: JSON.stringify(body) });
const json = async (url: string) => (await fetch(base + url)).json() as Promise<any>;
const events = async (res: Response) =>
  (await res.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')));

test('course list shows boiled-eggs not yet enrolled', async () => {
  const list = await json('/api/courses');
  const c = list.find((x: any) => x.id === 'boiled-eggs');
  assert.equal(c.enrollment, null);
});

test('enroll validates the pass mark', async () => {
  assert.equal((await post('/api/courses/boiled-eggs/enroll', { passMark: 150, engine: 'claude', model: 'sonnet' })).status, 400);
  assert.equal((await post('/api/courses/boiled-eggs/enroll', { passMark: 90, engine: 'claude', model: 'sonnet' })).status, 200);
  const d = await json('/api/courses/boiled-eggs');
  assert.equal(d.enrollment.passMark, 90);
  assert.equal(d.enrollment.position, 'l1');
});

test('settings can change the pass mark', async () => {
  const r = await fetch(base + '/api/courses/boiled-eggs/settings', { method: 'PATCH', body: JSON.stringify({ passMark: 85 }) });
  assert.equal(r.status, 200);
  assert.equal((await json('/api/courses/boiled-eggs')).enrollment.passMark, 85);
});

test('a turn streams text then done, and history is stored', async () => {
  const ev = await events(await post('/api/courses/boiled-eggs/turn', { message: null }));
  assert.ok(ev.some((e) => e.type === 'text'));
  assert.equal(ev.at(-1).type, 'done');
  const d = await json('/api/courses/boiled-eggs');
  assert.equal(d.messages.filter((m: any) => m.role === 'tutor').length, 1);
});

test('a second turn while one streams gets 409', async () => {
  const first = post('/api/courses/boiled-eggs/turn', { message: 'SLOW one' });
  await new Promise((r) => setTimeout(r, 0));
  const second = await post('/api/courses/boiled-eggs/turn', { message: 'two' });
  assert.equal(second.status, 409);
  await (await first).text();
});

test('a failing engine streams error then done', async () => {
  const ev = await events(await post('/api/courses/boiled-eggs/turn', { message: 'FAIL' }));
  assert.deepEqual(ev.map((e) => e.type).slice(-2), ['error', 'done']);
});

test('POST stop ends a streaming turn and forgets the session', async () => {
  await post('/api/courses/boiled-eggs/enroll', { passMark: 90, engine: 'claude', model: 'sonnet' });
  const turn = post('/api/courses/boiled-eggs/turn', { message: 'SLOW stop me' }).then((r) => r.text());
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await post('/api/courses/boiled-eggs/stop', {})).status, 200);
  await turn;
  const d = await json('/api/courses/boiled-eggs');
  assert.equal(d.enrollment.session, null);
  assert.match(d.messages.at(-1).text, /\(stopped\)$/);
});

test('a client that disconnects mid-turn stops it', async () => {
  const ctl = new AbortController();
  const req = fetch(base + '/api/courses/boiled-eggs/turn', { method: 'POST', body: JSON.stringify({ message: 'SLOW leave' }), signal: ctl.signal }).catch(() => {});
  await new Promise((r) => setTimeout(r, 50));
  ctl.abort();
  await req;
  await new Promise((r) => setTimeout(r, 100));
  const d = await json('/api/courses/boiled-eggs');
  assert.equal(d.enrollment.session, null);
  assert.match(d.messages.at(-1).text, /\(stopped\)$/);
  assert.equal((await post('/api/courses/boiled-eggs/turn', { message: 'next' })).status, 200);
});

test('bin, restore and delete forever', async () => {
  const id = 'deep-demo';
  await post(`/api/courses/${id}/enroll`, { passMark: 80, engine: 'claude', model: 'sonnet' });
  const find = async () => (await json('/api/courses')).find((x: any) => x.id === id);
  assert.equal((await find()).enrollment.binnedAt, null);

  assert.equal((await post(`/api/courses/${id}/bin`, {})).status, 200);
  const binned = await find();
  assert.ok(binned.enrollment.binnedAt);
  assert.equal(binned.enrollment.passMark, 80);            // data is kept

  assert.equal((await post(`/api/courses/${id}/restore`, {})).status, 200);
  assert.equal((await find()).enrollment.binnedAt, null);

  assert.equal((await fetch(base + `/api/courses/${id}/enrollment`, { method: 'DELETE' })).status, 200);
  assert.equal((await find()).enrollment, null);
  assert.equal((await fetch(base + `/api/courses/${id}/enrollment`, { method: 'DELETE' })).status, 404);
});

test('course detail carries the lesson stage', async () => {
  const d = await json('/api/courses/boiled-eggs');
  assert.deepEqual(d.stage, { name: 'learn', attempt: 0 });
});
