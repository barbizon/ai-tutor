import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadCourse } from './courses.ts';

// the sections every deep-style lesson needs, by heading prefix (see docs/course-format.md)
const DEEP_SECTIONS = ['Outcomes', 'Key terms', 'Learn', 'Worked example', 'Practice', 'Evidence', 'Rubric guidance', 'Tutor notes'];
const PRACTICE_LINES = ['Deliverable', 'Format and size', 'Format example', 'Judged on'];
const TERM_LINE = /^- \*\*[^*]+\*\*: .+ Example: .+/;

type Sections = Map<string, string[]>;       // heading text -> body lines

function sectionsOf(text: string): Sections {
  const out: Sections = new Map();
  let body: string[] | null = null;
  for (const line of text.split('\n')) {
    const h = line.match(/^## (.+?)\s*$/);
    if (h) { body = []; out.set(h[1], body); } else body?.push(line);
  }
  return out;
}

const find = (s: Sections, prefix: string) => [...s].find(([name]) => name.toLowerCase().startsWith(prefix.toLowerCase()))?.[1];

// term names of a Key terms section; the name without a trailing "(...)" counts too
function termNames(lines: string[]): string[] {
  return lines.flatMap((l) => {
    const name = l.match(/^- \*\*([^*]+)\*\*/)?.[1];
    return name ? [name, name.replace(/\s*\(.*\)\s*$/, '')] : [];
  }).map((n) => n.trim().toLowerCase());
}

export function validateCourse(id: string): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  let course;
  try { course = loadCourse(id); } catch (e) { return { errors: [`loader: ${(e as Error).message}`], warnings }; }

  const read = (rel: string) => {
    const full = path.join(course.dir, rel);
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
  };
  if (read('tutor.md') === null) errors.push('tutor.md is missing');
  for (const m of course.modules) if (read(m.file) === null) errors.push(`module ${m.id}: file missing: ${m.file}`);

  const known = new Set<string>();             // key terms of this lesson and all earlier ones
  for (const item of course.items) {
    const text = read(item.file);
    if (text === null) { errors.push(`${item.id}: file missing: ${item.file}`); continue; }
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
