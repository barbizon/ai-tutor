import fs from 'node:fs';
import path from 'node:path';
import { buildDir } from './builds.ts';
import type { Build, Material } from './builds.ts';
import { docxToText } from './docx.ts';

export const MAX_MATERIALS = 5;
export const MAX_MATERIAL_BYTES = 10 * 1024 * 1024;
const TYPES = ['.pdf', '.docx', '.md', '.txt'];
export const MATERIAL_TYPES_TEXT = 'PDF, Word (.docx), Markdown or text';

// private to the owner and git-ignored, even though the rest of data/ is shipped
export const materialsDir = (bid: string) => path.join(buildDir(bid), 'materials');

// Adds an uploaded file to a new-course build; returns an error text for a file that is refused.
// A .docx is also converted to text next to the original; a docx that cannot be converted is kept in the list with a problem.
export function addMaterial(b: Build, rawName: string, data: Buffer): string | null {
  const list = b.materials ?? [];
  if (list.length >= MAX_MATERIALS) return `You can add up to ${MAX_MATERIALS} files.`;
  const ext = path.extname(rawName).toLowerCase();
  if (!TYPES.includes(ext)) return `Use ${MATERIAL_TYPES_TEXT} files.`;
  if (!data.length) return 'This file is empty.';
  if (data.length > MAX_MATERIAL_BYTES) return 'Each file can be at most 10 MB.';
  const dir = materialsDir(b.id);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(rawName, path.extname(rawName)).replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 80).trim() || 'file';
  let name = base + ext;
  for (let n = 2; list.some((m) => m.name === name); n++) name = `${base}-${n}${ext}`;
  fs.writeFileSync(path.join(dir, name), data);
  const m: Material = { name, size: data.length, file: name };
  if (ext === '.docx') {
    try {
      fs.writeFileSync(path.join(dir, `${name}.md`), docxToText(data));
      m.file = `${name}.md`;
    } catch {
      m.problem = 'This Word file could not be read. The AI will build from the other files.';
    }
  }
  b.materials = [...list, m];
  return null;
}

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// The static "Owner's materials" part of the build prompt. Text files are read with read_file (path
// "materials/<file>"), PDFs with the CLI's Read tool by absolute path, so each line says which.
export function materialsPrompt(b: Build): string {
  const list = b.materials ?? [];
  if (b.kind !== 'new' || !b.materialsMode) return '';
  const lines = list.map((m) => {
    if (m.problem) return `- ${m.name}: unreadable, skip it`;
    return m.file.endsWith('.pdf') ? `- ${m.name} (PDF, ${kb(m.size)}): Read tool, path ${path.join(materialsDir(b.id), m.file)}`
      : `- ${m.name} (${kb(m.size)}): read_file, path materials/${m.file}`;
  });
  return `## Owner's materials\nMode: ${b.materialsMode}\n${lines.join('\n') || '(no readable file)'}`;
}

export const hasPdf = (b: Build) => !!b.materials?.some((m) => m.file.endsWith('.pdf'));
