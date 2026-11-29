import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type http from 'node:http';

process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');
process.env.AI_TUTOR_FAKE_ENGINE = '1';
process.env.AI_TUTOR_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
const { createServer } = await import('../src/server.ts');
const { buildSystemPrompt } = await import('../src/builder.ts');
const { getBuild, buildDir } = await import('../src/builds.ts');
const { readFile, writeFile } = await import('../src/builder-tools.ts');
const { buildClaudeArgs } = await import('../src/engines/claude.ts');
const { docxToText } = await import('../src/docx.ts');
const { signIn } = await import('../src/users.ts');
const { makeAuthor } = await import('./helpers.ts');

// a minimal .docx: a zip holding word/document.xml (deflate), with a central directory
function zip(name: string, content: string): Buffer {
  const data = zlib.deflateRawSync(Buffer.from(content));
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(n.length, 28);
  const offset = local.length + n.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + n.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}
const para = (text: string, extra = '') => `<w:p><w:pPr>${extra}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const docx = zip('word/document.xml', `<w:document><w:body>${[
  para('Gardening 101', '<w:pStyle w:val="Heading1"/>'), para('Soil &amp; water'), para('Test the soil', '<w:numPr><w:ilvl w:val="0"/></w:numPr>'),
].join('')}</w:body></w:document>`);

let server: http.Server;
let base: string;
let A: string, B: string;                  // two authors' cookies
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const a = signIn('Ann', 'ann@example.com'), b = signIn('Bob', 'bob@example.com');
  makeAuthor(a.id); makeAuthor(b.id);
  A = `ai_tutor_user=${a.id}`; B = `ai_tutor_user=${b.id}`;
});
after(() => { server.close(); });

const call = (who: string, url: string, body?: BodyInit | object, method = 'POST') =>
  fetch(base + url, { method, headers: { cookie: who }, body: body === undefined ? undefined : body instanceof Uint8Array || typeof body === 'string' ? body as BodyInit : JSON.stringify(body) });
const create = async (who = A, extra: object = {}, description = '') =>
  (await (await call(who, '/api/builds', { title: 'Garden', description, category: 'Gardening', withMaterials: true, ...extra })).json()) as any;
const upload = (who: string, bid: string, name: string, data: Uint8Array | string) =>
  call(who, `/api/builds/${bid}/materials?name=${encodeURIComponent(name)}`, data);

test('a course with files needs no description; without files it still does', async () => {
  const b = await create();
  assert.equal(b.description, '');
  assert.equal(b.materialsMode, 'guide');
  assert.deepEqual(b.materials, []);
  assert.equal((await call(A, '/api/builds', { title: 'x', description: '', category: 'c' })).status, 400);
  assert.equal((await call(A, '/api/builds', { title: '', category: 'c', withMaterials: true })).status, 400);
  assert.equal((await create(A, { followExactly: true })).materialsMode, 'exact');
});

test('upload accepts pdf, docx, md and txt and refuses other types and empty files', async () => {
  const b = await create();
  for (const name of ['a.pdf', 'b.md', 'c.txt', 'd.docx']) assert.equal((await upload(A, b.id, name, name === 'd.docx' ? docx : 'hello')).status, 200, name);
  assert.equal((await upload(A, b.id, 'e.exe', 'x')).status, 400);
  const b2 = await create();
  assert.equal((await upload(A, b2.id, 'e.md', '')).status, 400);
  assert.deepEqual(getBuild(b2.id)!.materials, []);
});

test('a file over 10 MB is refused, 10 MB exactly is accepted', async () => {
  const b = await create();
  assert.equal((await upload(A, b.id, 'big.txt', Buffer.alloc(10 * 1024 * 1024 + 1, 'a'))).status, 413);
  assert.equal((await upload(A, b.id, 'ok.txt', Buffer.alloc(10 * 1024 * 1024, 'a'))).status, 200);
});

test('at most 5 files per build', async () => {
  const b = await create();
  for (let i = 0; i < 5; i++) assert.equal((await upload(A, b.id, `f${i}.txt`, 'x')).status, 200);
  assert.equal((await upload(A, b.id, 'f6.txt', 'x')).status, 400);
  assert.equal(getBuild(b.id)!.materials!.length, 5);
});

test('files go only to a new-course build that has not started, and only for its owner', async () => {
  const plain = (await (await call(A, '/api/builds', { title: 'Plain', description: 'd', category: 'c' })).json()) as any;
  assert.equal((await upload(A, plain.id, 'a.txt', 'x')).status, 400);          // created without files
  const b = await create();
  assert.equal((await upload(B, b.id, 'a.txt', 'x')).status, 404);              // not Bob's build
  assert.equal((await upload(A, 'b-nope', 'a.txt', 'x')).status, 404);
  await call(A, `/api/builds/${b.id}/turn`, { message: 'hi' }).then((r) => r.text());
  assert.equal((await upload(A, b.id, 'late.txt', 'x')).status, 409);           // the interview has started
});

test('a .docx is converted to text next to the original', async () => {
  const b = await create();
  const m = ((await (await upload(A, b.id, 'plan.docx', docx)).json()) as any).materials[0];
  assert.equal(m.file, 'plan.docx.md');
  const dir = path.join(buildDir(b.id), 'materials');
  assert.ok(fs.existsSync(path.join(dir, 'plan.docx')));
  assert.equal(fs.readFileSync(path.join(dir, 'plan.docx.md'), 'utf8'), '# Gardening 101\n\nSoil & water\n\n- Test the soil\n');
  assert.equal(docxToText(docx), '# Gardening 101\n\nSoil & water\n\n- Test the soil\n');
});

test('a corrupt .docx is reported and the other files and the interview carry on', async () => {
  const b = await create();
  await upload(A, b.id, 'notes.md', '# Notes');
  const r = await upload(A, b.id, 'broken.docx', 'this is not a zip');
  assert.equal(r.status, 200);
  const cur = getBuild(b.id)!;
  assert.match(cur.materials![1].problem!, /could not be read/);
  assert.equal(cur.materials![0].problem, undefined);
  const prompt = buildSystemPrompt(cur, 'interview');
  assert.match(prompt, /broken\.docx: unreadable/);
  const turn = await (await call(A, `/api/builds/${b.id}/turn`, { message: null })).text();
  assert.match(turn, /fake builder/);
});

test('the materials and the mode are in the static build prompt of the interview and of every unit', async () => {
  const b = await create(A, { followExactly: true });
  await upload(A, b.id, 'syllabus.md', '# Syllabus');
  await upload(A, b.id, 'handbook.pdf', '%PDF-1.4');
  const cur = getBuild(b.id)!;
  for (const mode of ['interview', 'unit', 'fix'] as const) {
    const prompt = buildSystemPrompt(cur, mode);
    assert.match(prompt, /## Owner's materials\nMode: exact\n/);
    assert.match(prompt, /syllabus\.md .*read_file, path materials\/syllabus\.md/);
    assert.match(prompt, new RegExp(`handbook\\.pdf \\(PDF.*Read tool, path ${buildDir(b.id)}/materials/handbook\\.pdf`));
  }
  assert.equal(buildSystemPrompt(cur, 'unit'), buildSystemPrompt(cur, 'unit'));
  assert.match(buildSystemPrompt(cur, 'interview'), /^# Course builder/);
  assert.match(fs.readFileSync(path.join(import.meta.dirname, '..', 'platform', 'builder-rules.md'), 'utf8'), /## Owner's materials/);
  const noFiles = (await (await call(A, '/api/builds', { title: 'No', description: 'd', category: 'c' })).json()) as any;
  assert.doesNotMatch(buildSystemPrompt(getBuild(noFiles.id)!, 'interview'), /Owner's materials\nMode/);
});

test('the read tool reads materials but cannot write or escape them', async () => {
  const b = await create();
  await upload(A, b.id, 'notes.md', '# Notes\nHello');
  assert.deepEqual(readFile(b.id, { path: 'materials/notes.md' }), { ok: true, text: '# Notes\nHello' });
  assert.equal(readFile(b.id, { path: 'materials/nope.md' }).ok, false);
  assert.equal(readFile(b.id, { path: 'materials/../build.json' }).ok, false);
  assert.equal(writeFile(b.id, { path: 'materials/notes.md', content: 'changed' }).ok, true);      // lands in the course folder
  assert.equal(fs.readFileSync(path.join(buildDir(b.id), 'materials', 'notes.md'), 'utf8'), '# Notes\nHello');
});

test('the CLI may Read only the materials folder, and only when there are PDFs', () => {
  const o = { enrollmentId: 'b', cwd: '/x', systemPrompt: 's', message: 'm', model: 'sonnet', sessionId: null, signal: new AbortController().signal, onEvent: () => {},
    mcp: { name: 'builder', script: 's.ts', env: {}, tools: ['read_file'] }, builtinTools: ['WebSearch', 'WebFetch'] };
  const plain = buildClaudeArgs(o, 'id');
  assert.equal(plain[plain.indexOf('--tools') + 1], 'WebSearch,WebFetch');
  const withPdf = buildClaudeArgs({ ...o, readDirs: ['/data/builds/b1/materials'] }, 'id');
  assert.equal(withPdf[withPdf.indexOf('--tools') + 1], 'WebSearch,WebFetch,Read');
  assert.equal(withPdf[withPdf.indexOf('--allowedTools') + 1], 'WebSearch,WebFetch,Read(//data/builds/b1/materials/**),mcp__builder__read_file');
});

test('deleting a build removes its materials', async () => {
  const b = await create();
  await upload(A, b.id, 'notes.md', 'x');
  const dir = path.join(buildDir(b.id), 'materials');
  assert.ok(fs.existsSync(dir));
  assert.equal((await call(A, `/api/builds/${b.id}`, undefined, 'DELETE')).status, 200);
  assert.ok(!fs.existsSync(dir));
});
