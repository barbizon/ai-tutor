import { readCourseFile } from './courses.ts';
import type { Course, Item } from './courses.ts';
import { loadSteps } from './steps.ts';
import { find, sectionsOf } from './validate.ts';

// "- **Bold** and `code`" -> "Bold and code"
const plain = (s: string) => s.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();

const bullets = (lines: string[] | undefined) => (lines ?? []).filter((l) => l.startsWith('- ')).map((l) => plain(l.slice(2)));

function stepMix(course: Course, item: Item) {
  const steps = loadSteps(course, item);
  if (!steps) return null;
  const byType = { explain: 0, example: 0, choice: 0, short: 0, open: 0 };
  for (const s of steps) byType[s.type]++;
  return { total: steps.length, byType };
}

// the course as the syllabus page shows it: modules and lessons with outcomes, key terms and the step mix
export function syllabusJson(c: Course) {
  return {
    id: c.id, title: c.title, description: c.description, audience: c.audience, category: c.category, language: c.language, style: c.style,
    defaultPassMark: c.defaultPassMark, icon: c.icon, color: c.color,
    modules: c.modules.map((m) => ({
      id: m.id, title: m.title,
      outcomes: bullets(find(sectionsOf(readCourseFile(c, m.file)), 'Outcomes')),
      items: c.items.filter((i) => i.moduleId === m.id).map((i) => {
        const sections = sectionsOf(readCourseFile(c, i.file));
        return {
          id: i.id, kind: i.kind, title: i.title, gated: i.gated,
          outcomes: bullets(find(sections, 'Outcomes')),
          keyTerms: (find(sections, 'Key terms') ?? []).flatMap((l) => l.match(/^- \*\*(.+?)\*\*/)?.[1] ?? []),
          steps: i.kind === 'lesson' ? stepMix(c, i) : null,
          ...(i.rubricSplit && { rubricSplit: i.rubricSplit }),
        };
      }),
    })),
  };
}
