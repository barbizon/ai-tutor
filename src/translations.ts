import { LANGUAGES } from './languages.ts';
import type { Course } from './courses.ts';

// A translation group: a course, the course it was translated from, and every course translated from either.
// Returns the other members of the course's group.
export function translationGroup(all: Course[], course: Course): Course[] {
  const roots = new Set([course.id, ...(course.translatedFrom ? [course.translatedFrom] : [])]);
  return all.filter((c) => c.id !== course.id && (roots.has(c.id) || (c.translatedFrom !== undefined && roots.has(c.translatedFrom))));
}

// the group in the order of the language list, as the pages show it
export function translationsOf(all: Course[], course: Course, show: (c: Course) => boolean): { id: string; language: string; title: string }[] {
  const order = (c: Course) => LANGUAGES.findIndex((l) => l.code === c.language);
  return translationGroup(all, course).filter(show).sort((a, b) => order(a) - order(b))
    .map((c) => ({ id: c.id, language: c.language, title: c.title }));
}
