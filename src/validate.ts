import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadCourse } from './courses.ts';
import type { Course, Item } from './courses.ts';
import { validateRubric } from './grading.ts';
import { loadSteps } from './steps.ts';

// the sections every deep-style lesson needs, by heading prefix (see docs/course-format.md)
const DEEP_SECTIONS = ['Outcomes', 'Key terms', 'Learn', 'Worked example', 'Practice', 'Evidence', 'Rubric guidance', 'Tutor notes'];
const PRACTICE_LINES = ['Deliverable', 'Format and size', 'Format example', 'Judged on'];
const TERM_LINE = /^- \*\*[^*]+\*\*: .+ Example: .+/;

type Sections = Map<string, string[]>;       // heading text -> body lines

export function sectionsOf(text: string): Sections {
  const out: Sections = new Map();
  let body: string[] | null = null;
  for (const line of text.split('\n')) {
    const h = line.match(/^## (.+?)\s*$/);
    if (h) { body = []; out.set(h[1], body); } else body?.push(line);
  }
  return out;
}

export const find = (s: Sections, prefix: string) => [...s].find(([name]) => name.toLowerCase().startsWith(prefix.toLowerCase()))?.[1];

// term names of a Key terms section; the name without a trailing "(...)" counts too
function termNames(lines: string[]): string[] {
  return lines.flatMap((l) => {
    const name = l.match(/^- \*\*([^*]+)\*\*/)?.[1];
    return name ? [name, name.replace(/\s*\(.*\)\s*$/, '')] : [];
  }).map((n) => n.trim().toLowerCase());
}

const STEP_TYPES = ['explain', 'example', 'choice', 'short', 'open'];

// checks of a lesson's steps file (see docs/course-format.md); `terms` are the lesson's lower-cased Key term names
function validateSteps(course: Course, item: Item, terms: string[]): string[] {
  const errors: string[] = [];
  let steps;
  try { steps = loadSteps(course, item); } catch (e) { return [`${item.id}: steps file is not valid YAML: ${(e as Error).message}`]; }
  if (!steps) return errors;
  const ids = new Set<string>();
  for (const s of steps as any[]) {
    const at = `${item.id}: step ${s.id}`;
    if (ids.has(s.id)) errors.push(`${item.id}: duplicate step id "${s.id}"`);
    ids.add(s.id);
    if (!STEP_TYPES.includes(s.type)) { errors.push(`${at}: unknown type "${s.type}"`); continue; }
    if (s.type === 'explain' && s.term && !terms.includes(String(s.term).toLowerCase())) {
      errors.push(`${at}: term "${s.term}" is not a Key term of this lesson`);
    }
    if (s.type === 'short' && !(Array.isArray(s.accept) && s.accept.length)) errors.push(`${at}: a short step needs at least one accept answer`);
    if (s.type === 'choice' && !(s.options ?? []).some((o: any) => o.key === s.answer)) {
      errors.push(`${at}: answer "${s.answer}" is not among the options`);
    }
    if (s.type === 'open') {
      const bad = validateRubric(s.rubric ?? []);
      if (bad) errors.push(`${at}: ${bad}`);
      if (s.gate && (s.variants ?? []).length < 2) errors.push(`${at}: a gated step needs at least 2 variants`);
      if (s.gate && s.kind !== 'assessment') errors.push(`${at}: a gated step must be kind: assessment`);
      for (const label of PRACTICE_LINES) {
        if (!new RegExp(`^\\s*(?:[-*]\\s+)?\\*{0,2}${label}`, 'im').test(s.task ?? '')) errors.push(`${at}: task lacks the "${label}" line`);
      }
    }
  }
  // a gated lesson only passes on a graded assessment: without one the learner is stuck on it
  if (item.gated && !(steps as any[]).some((s) => s.type === 'open' && s.kind === 'assessment')) {
    errors.push(`${item.id}: a gated lesson needs an open step with kind: assessment`);
  }
  return errors;
}

export function validateCourse(id: string, root?: string): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  let course;
  try { course = loadCourse(id, root); } catch (e) { return { errors: [`loader: ${(e as Error).message}`], warnings }; }

  const read = (rel: string) => {
    const full = path.join(course.dir, rel);
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
  };
  if (read('tutor.md') === null) errors.push('tutor.md is missing');
  if (!course.items.length) errors.push('the course has no lessons');
  for (const m of course.modules) if (read(m.file) === null) errors.push(`module ${m.id}: file missing: ${m.file}`);

  const known = new Set<string>();             // key terms of this lesson and all earlier ones
  for (const item of course.items) {
    const text = read(item.file);
    if (text === null) { errors.push(`${item.id}: file missing: ${item.file}`); continue; }
    errors.push(...validateSteps(course, item, termNames(find(sectionsOf(text), 'Key terms') ?? [])));
    if (item.kind === 'exam') {
      const total = Object.values(item.rubricSplit ?? {}).reduce((a, b) => a + b, 0);
      if (total !== 100) errors.push(`${item.id}: rubricSplit sums to ${total}, must be 100`);
      continue;
    }
    if (course.style !== 'deep') continue;

    const sections = sectionsOf(text);
    for (const name of DEEP_SECTIONS) if (!find(sections, name)) errors.push(`${item.id}: missing section "${name}"`);

    const terms = find(sections, 'Key terms') ?? [];
    for (const line of terms.filter((l) => l.trim())) {
      if (!TERM_LINE.test(line)) errors.push(`${item.id}: malformed Key terms line (want "- **Term**: definition. Example: ..."): ${line.trim().slice(0, 60)}`);
    }
    for (const t of termNames(terms)) known.add(t);

    const practice = find(sections, 'Practice');
    if (practice) {
      for (const label of PRACTICE_LINES) {
        if (!practice.some((l) => l.startsWith(`- **${label}`))) errors.push(`${item.id}: Practice lacks the "${label}" line`);
      }
    }
    for (const sectionName of ['Practice', 'Evidence']) {
      const lines = find(sections, sectionName) ?? [];
      const bold = lines.filter((l) => !PRACTICE_LINES.some((p) => l.startsWith(`- **${p}`)))
        .flatMap((l) => [...l.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1].trim()));
      for (const b of new Set(bold)) {
        if (!known.has(b.toLowerCase())) warnings.push(`${item.id}: "${b}" in ${sectionName} is not in Key terms of this or an earlier lesson`);
      }
    }
  }
  return { errors, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const id = process.argv[2];
  if (!id) { console.error('usage: npm run validate-course -- <course-id>'); process.exit(2); }
  const { errors, warnings } = validateCourse(id);
  for (const e of errors) console.log(`ERROR   ${e}`);
  for (const w of warnings) console.log(`WARNING ${w}`);
  console.log(`${id}: ${errors.length} error(s), ${warnings.length} warning(s)`);
  process.exit(errors.length ? 1 : 0);
}
