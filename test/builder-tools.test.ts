import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const fixtures = path.join(import.meta.dirname, 'fixtures', 'courses');
process.env.AI_TUTOR_COURSES = fixtures;
const { createBuild, draftRoot, getBuild } = await import('../src/builds.ts');
const tools = await import('../src/builder-tools.ts');
import type { Outline } from '../src/builds.ts';

let bid: string;
let courseId: string;
beforeEach(() => {
  process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  const b = createBuild({ kind: 'new', title: 'Tool Test', description: 'd', category: 'Cat', model: 'sonnet' });
  bid = b.id;
  courseId = b.courseId;
});

const outline = (over: Partial<Outline['modules'][number]> = {}): Outline => ({
  id: 'ignored', title: 'T', description: 'd', audience: 'a', category: '', style: 'practical', defaultPassMark: 80, icon: '📘', color: '#123456',
  modules: [{ id: 'm1', title: 'M', goal: 'g', lessons: [{ id: 'l1', title: 'L1', goal: 'g', gate: true }],
    exam: { id: 'x1', title: 'X', rubricSplit: { a: 50, b: 50 } }, ...over }],
});

test('writeFile writes nested paths inside the draft course folder', () => {
  assert.equal(tools.writeFile(bid, { path: 'modules/01-a/l1.md', content: 'hi' }).ok, true);
  assert.equal(fs.readFileSync(path.join(draftRoot(bid), courseId, 'modules', '01-a', 'l1.md'), 'utf8'), 'hi');
});

test('writeFile rejects paths outside the draft course folder', () => {
  for (const p of ['../x', 'a/../../x', '/etc/x']) {
    const r = tools.writeFile(bid, { path: p, content: 'no' });
    assert.equal(r.ok, false, p);
  }
  assert.equal(fs.existsSync(path.join(draftRoot(bid), 'x')), false);
  assert.equal(tools.readFile(bid, { path: '../../build.json' }).ok, false);
});

test('readFile and listFiles see what was written', () => {
  tools.writeFile(bid, { path: 'b.md', content: 'B' });
  tools.writeFile(bid, { path: 'a/a.md', content: 'A' });
  assert.deepEqual(tools.readFile(bid, { path: 'b.md' }), { ok: true, text: 'B' });
  assert.equal(tools.readFile(bid, { path: 'missing.md' }).ok, false);
  assert.equal(tools.listFiles(bid).text, ['a/a.md', 'b.md'].join('\n'));
});

test('writeNotes replaces research.md', () => {
  tools.writeNotes(bid, { content: 'one' });
  tools.writeNotes(bid, { content: 'two' });
  assert.equal(fs.readFileSync(path.join(process.env.AI_TUTOR_DATA!, 'builds', bid, 'research.md'), 'utf8'), 'two');
});

test('proposeOutline rejects duplicate ids, a bad rubricSplit and an empty outline', () => {
  assert.match(tools.proposeOutline(bid, { outline: outline({ exam: { id: 'l1', title: 'X', rubricSplit: { a: 100 } } }) }).text, /duplicate id "l1"/);
  assert.match(tools.proposeOutline(bid, { outline: outline({ exam: { id: 'x1', title: 'X', rubricSplit: { a: 50, b: 40 } } }) }).text, /sums to 90/);
  assert.equal(tools.proposeOutline(bid, { outline: outline({ lessons: [] }) }).ok, false);
  assert.equal(getBuild(bid)!.phase, 'interview');
});

test('proposeOutline stores a valid outline under the build course id and sets phase outline', () => {
  assert.equal(tools.proposeOutline(bid, { outline: outline() }).ok, true);
  const b = getBuild(bid)!;
  assert.equal(b.phase, 'outline');
  assert.equal(b.outline!.id, courseId);
  assert.equal(b.outline!.category, 'Cat');
  tools.proposeOutline(bid, { outline: { ...outline(), category: 'Own' } });
  assert.equal(getBuild(bid)!.outline!.category, 'Own');
});

test('validateDraft on a copy of steps-demo has 0 errors; breaking a file shows the error', () => {
  fs.cpSync(path.join(fixtures, 'steps-demo'), path.join(draftRoot(bid), courseId), { recursive: true });
  // the manifest id must equal the folder name
  const yaml = path.join(draftRoot(bid), courseId, 'course.yaml');
  fs.writeFileSync(yaml, fs.readFileSync(yaml, 'utf8').replace('id: steps-demo', `id: ${courseId}`));
  assert.match(tools.validateDraft(bid).text, /^0 error\(s\)/);
  fs.rmSync(path.join(draftRoot(bid), courseId, 'l2.md'));
  const r = tools.validateDraft(bid);
  assert.match(r.text, /^1 error\(s\)/);
  assert.match(r.text, /ERROR l2: file missing/);
});
