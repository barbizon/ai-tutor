import fs from 'node:fs';
import path from 'node:path';

// Folders travel as one JSON file: { format, version, ..., files: { relativePath: textContent } }.
export class PortError extends Error {
  status: number;
  constructor(message: string) { super(message); this.status = 400; }
}

// every text file under dir, by path relative to dir (with "/"); `skip` names top-level folders to leave out
export function readTree(dir: string, skip: string[] = []): Record<string, string> {
  const files: Record<string, string> = {};
  for (const rel of fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
    const full = path.join(dir, rel);
    if (skip.includes(rel.split(path.sep)[0]) || !fs.statSync(full).isFile()) continue;
    const text = fs.readFileSync(full, 'utf8');
    if (!text.includes('\0')) files[rel.split(path.sep).join('/')] = text;       // binary files do not travel
  }
  return files;
}

// the uploaded file must be { format, version: 1, files } with text values and safe paths
export function checkUpload(body: any, format: string): Record<string, string> {
  if (!body || body.format !== format || body.version !== 1) throw new PortError(`This is not an ${format} file.`);
  const files = body.files;
  if (!files || typeof files !== 'object' || Array.isArray(files) || !Object.keys(files).length) throw new PortError('The file has no files in it.');
  for (const [rel, text] of Object.entries(files)) {
    if (typeof text !== 'string') throw new PortError(`${rel} is not text.`);
    if (!rel || rel.includes('..') || rel.startsWith('/')) throw new PortError(`The file path "${rel}" is not allowed.`);
  }
  return files as Record<string, string>;
}

export function writeTree(dir: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
}
