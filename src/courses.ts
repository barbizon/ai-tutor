import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { coursesDir } from './paths.ts';
import { DEFAULT_LANGUAGE, isLanguage } from './languages.ts';
import type { Language } from './languages.ts';

export type RubricSplit = Record<string, number>;
export type Item = { id: string; kind: 'lesson' | 'exam'; title: string; moduleId: string;
                     file: string; gated: boolean; rubricSplit?: RubricSplit };
export type Style = 'practical' | 'deep';
export type Course = { id: string; title: string; description: string; audience: string; category: string; language: Language; translatedFrom?: string;
                       style: Style; defaultPassMark: number; dir: string; icon: string; color: string;
                       modules: { id: string; title: string; file: string }[];
                       items: Item[] };

type RawLesson = { id: string; title: string; file: string; gate?: boolean };
type RawExam = { id: string; title: string; file: string; rubricSplit: RubricSplit };
type RawModule = { id: string; title: string; file: string; lessons?: RawLesson[]; exam?: RawExam };

// a pleasant colour from the course id when course.yaml has none
function colorFor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 131 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 55%, 48%)`;
}

export function loadCourse(id: string, root: string = coursesDir()): Course {
  const dir = path.join(root, id);
  const manifest = path.join(dir, 'course.yaml');
  if (!fs.existsSync(manifest)) throw new Error(`course not found: ${id}`);
  const raw = parse(fs.readFileSync(manifest, 'utf8'));
  if (!raw || raw.id !== id || !Array.isArray(raw.modules)) throw new Error(`invalid course.yaml in ${id}`);
  if (raw.style !== undefined && raw.style !== 'practical' && raw.style !== 'deep') throw new Error(`invalid style in ${id}`);
  if (raw.language !== undefined && !isLanguage(raw.language)) throw new Error(`invalid language in ${id}`);
  const modules: Course['modules'] = [];
  const items: Item[] = [];
  for (const m of raw.modules as RawModule[]) {
    modules.push({ id: m.id, title: m.title, file: m.file });
    for (const l of m.lessons ?? []) {
      items.push({ id: l.id, kind: 'lesson', title: l.title, moduleId: m.id, file: l.file, gated: l.gate === true });
    }
    if (m.exam) {
      const e = m.exam;
      items.push({ id: e.id, kind: 'exam', title: e.title, moduleId: m.id, file: e.file, gated: true, rubricSplit: e.rubricSplit });
    }
  }
  return {
    id, title: raw.title, description: raw.description ?? '', audience: raw.audience ?? '', category: raw.category ?? '',
    language: raw.language ?? DEFAULT_LANGUAGE,
    ...(typeof raw.translatedFrom === 'string' ? { translatedFrom: raw.translatedFrom } : {}),
    style: raw.style ?? 'deep',
    defaultPassMark: raw.defaultPassMark ?? 80, dir,
    icon: raw.icon ?? '📘', color: raw.color ?? colorFor(id), modules, items,
  };
}

export function listCourses(): Course[] {
  const root = coursesDir();
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, 'course.yaml')))
    .flatMap((d) => {
      // one broken folder (say, a copied course with the old id) must not take the catalog down for everyone
      try { return [loadCourse(d.name)]; } catch (e) { console.error(`skipped course ${d.name}: ${(e as Error).message}`); return []; }
    });
}

export function readCourseFile(course: Course, relPath: string): string {
  const full = path.resolve(course.dir, relPath);
  if (full !== course.dir && !full.startsWith(course.dir + path.sep)) throw new Error('path escapes the course folder');
  return fs.readFileSync(full, 'utf8');
}
