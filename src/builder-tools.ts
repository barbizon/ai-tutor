import fs from 'node:fs';
import path from 'node:path';
import { buildDir, draftFiles, draftRoot, getBuild, saveBuild } from './builds.ts';
import type { Outline } from './builds.ts';
import { materialsDir } from './materials.ts';
import { validateCourse } from './validate.ts';
import type { ToolResult } from './tools.ts';

export const BUILDER_TOOL_NAMES = ['write_file', 'read_file', 'list_files', 'write_notes', 'validate', 'propose_outline'];

const ok = (text: string): ToolResult => ({ ok: true, text });
const no = (text: string): ToolResult => ({ ok: false, text });

// absolute path inside the draft course folder, or an error text
function confined(bid: string, rel: string): { full: string } | { error: string } {
  const b = getBuild(bid);
  if (!b) return { error: `no build ${bid}` };
  const dir = path.resolve(draftRoot(bid), b.courseId);
  const full = path.resolve(dir, rel);
  if (path.isAbsolute(rel) || !full.startsWith(dir + path.sep)) return { error: 'path must stay inside the course folder' };
  return { full };
}

export function writeFile(bid: string, a: { path: string; content: string }): ToolResult {
  const t = confined(bid, a.path);
  if ('error' in t) return no(t.error);
  fs.mkdirSync(path.dirname(t.full), { recursive: true });
  fs.writeFileSync(t.full, a.content);
  return ok(`wrote ${a.path}`);
}

// "materials/<file>" is the owner's uploaded files: readable, never writable (writeFile does not know the prefix)
function materialPath(bid: string, rel: string): string | null {
  if (!rel.startsWith('materials/')) return null;
  const dir = materialsDir(bid);
  const full = path.resolve(dir, rel.slice('materials/'.length));
  return full.startsWith(dir + path.sep) ? full : null;
}

export function readFile(bid: string, a: { path: string }): ToolResult {
  const m = materialPath(bid, a.path);
  if (m) return fs.existsSync(m) ? ok(fs.readFileSync(m, 'utf8')) : no(`file not found: ${a.path}`);
  const t = confined(bid, a.path);
  if ('error' in t) return no(t.error);
  if (!fs.existsSync(t.full)) return no(`file not found: ${a.path}`);
  return ok(fs.readFileSync(t.full, 'utf8'));
}

export function listFiles(bid: string): ToolResult {
  return ok(draftFiles(bid).join('\n'));
}

export function writeNotes(bid: string, a: { content: string }): ToolResult {
  fs.mkdirSync(buildDir(bid), { recursive: true });
  fs.writeFileSync(path.join(buildDir(bid), 'research.md'), a.content);
  return ok('notes saved');
}

export function validateDraft(bid: string): ToolResult {
  const b = getBuild(bid);
  if (!b) return no(`no build ${bid}`);
  const { errors, warnings } = validateCourse(b.courseId, draftRoot(bid));
  const lines = [`${errors.length} error(s), ${warnings.length} warning(s)`,
    ...errors.map((e) => `ERROR ${e}`), ...warnings.map((w) => `WARNING ${w}`)];
  return ok(lines.join('\n'));
}

export function proposeOutline(bid: string, a: { outline: Outline }): ToolResult {
  const b = getBuild(bid);
  if (!b) return no(`no build ${bid}`);
  const o = { ...a.outline, id: b.courseId, category: a.outline.category?.trim() || b.category, language: b.language };
  const ids = o.modules.flatMap((m) => [m.id, ...m.lessons.map((l) => l.id), ...(m.exam ? [m.exam.id] : [])]);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) return no(`duplicate id "${dup}": module, lesson and exam ids must be unique`);
  if (!o.modules.some((m) => m.lessons.length)) return no('the outline needs at least one lesson');
  for (const e of o.modules.flatMap((m) => m.exam ?? [])) {
    const total = Object.values(e.rubricSplit).reduce((s, n) => s + n, 0);
    if (total !== 100) return no(`exam ${e.id}: rubricSplit sums to ${total}, must be 100`);
  }
  b.outline = o;
  b.phase = 'outline';
  saveBuild(b);
  return ok('outline saved; the owner will review it');
}
