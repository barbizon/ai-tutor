import { LANGUAGES } from './languages.ts';
import type { Course } from './courses.ts';

// A translation group: every course linked to this one through "translated from", in any direction and any number of
// steps (an original, its translations, and translations of those). Returns the other members of the group.
export function translationGroup(all: Course[], course: Course): Course[] {
  const ids = new Set([course.id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const c of all) {
      const linked = ids.has(c.id) ? c.translatedFrom : c.translatedFrom !== undefined && ids.has(c.translatedFrom) ? c.id : undefined;
      if (linked && !ids.has(linked)) { ids.add(linked); grew = true; }
    }
  }
  return all.filter((c) => c.id !== course.id && ids.has(c.id));
}

// the group in the order of the language list, as the pages show it
export function translationsOf(all: Course[], course: Course, show: (c: Course) => boolean): { id: string; language: string; title: string }[] {
  const order = (c: Course) => LANGUAGES.findIndex((l) => l.code === c.language);
  return translationGroup(all, course).filter(show).sort((a, b) => order(a) - order(b))
    .map((c) => ({ id: c.id, language: c.language, title: c.title }));
}
