import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function coursesDir(): string {
  return process.env.AI_TUTOR_COURSES ?? path.join(ROOT, 'courses');
}

export function dataDir(): string {
  return process.env.AI_TUTOR_DATA ?? path.join(ROOT, 'data');
}
