import { loadCourse } from './courses.ts';
import { CAUSES, readCorrections, runNumber, runsOf } from './enrollment.ts';
import type { Cause, Correction } from './enrollment.ts';

type Counts = Record<Cause, number>;
const zero = (): Counts => Object.fromEntries(CAUSES.map((c) => [c, 0])) as Counts;

// corrections of every run of the course (binned ones too), grouped per item in course order and per concept
export function courseInsights(courseId: string) {
  const course = loadCourse(courseId);
  const known = new Set(course.items.map((i) => i.id));
  const entries = runsOf(courseId).flatMap((p) => {
    const run = `Run ${runNumber(p)}`;
    return readCorrections(p.id).filter((c) => known.has(c.itemId)).map((c) => ({ ...c, run }));
  }).sort((a, b) => a.at.localeCompare(b.at));

  const totals = zero();
  for (const e of entries) totals[e.cause]++;

  const items = [];
  for (const item of course.items) {
    const mine = entries.filter((e) => e.itemId === item.id);
    if (!mine.length) continue;
    const causes = zero();
    const byConcept = new Map<string, typeof mine>();
    for (const e of mine) {
      causes[e.cause]++;
      const key = e.concept.trim().toLowerCase();
      byConcept.set(key, [...(byConcept.get(key) ?? []), e]);
    }
    const concepts = [...byConcept.values()].map((list) => {
      const c = zero();
      for (const e of list) c[e.cause]++;
      return {
        concept: list[0].concept.trim(), count: list.length, causes: c,
        examples: list.slice(-3).reverse().map((e) => ({ learnerSaid: e.learnerSaid, correction: e.correction, run: e.run, at: e.at })),
      };
    }).sort((a, b) => b.count - a.count);
    items.push({ itemId: item.id, title: item.title, count: mine.length, causes, concepts });
  }

  const titleOf = new Map(course.items.map((i) => [i.id, i.title]));
  const recent = entries.slice(-50).reverse().map((e: Correction & { run: string }) => ({
    itemId: e.itemId, itemTitle: titleOf.get(e.itemId), concept: e.concept, learnerSaid: e.learnerSaid,
    correction: e.correction, cause: e.cause, run: e.run, at: e.at,
  }));
  return { courseId, title: course.title, totals, items, recent };
}
