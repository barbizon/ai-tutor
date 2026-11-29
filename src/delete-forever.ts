import fs from 'node:fs';
import path from 'node:path';
import { listCourses } from './courses.ts';
import type { Course } from './courses.ts';
import { dataDir } from './paths.ts';
import { runsOf, saveProgress } from './enrollment.ts';
import { clearApproval } from './approvals.ts';
import { unassignCourse } from './business.ts';
import { deleteBuildsOf } from './builds.ts';
import { dropEstimate } from './estimates.ts';
import { eraseFeedback } from './feedback.ts';
import { removeCourseOwner, setArchived } from './users.ts';

const DAY_MS = 86400_000;

// the facts shown before an archived course is deleted forever; every run counts: any learner, binned ones too
export function deleteCheck(course: Course) {
  const runs = runsOf(course.id);
  const lastOpenedAt = runs.map((r) => r.lastActivityAt).sort().at(-1) ?? null;
  return {
    unfinished: runs.filter((r) => r.position !== 'completed').length,
    lastOpenedAt,
    daysAgo: lastOpenedAt ? Math.floor((Date.now() - new Date(lastOpenedAt).getTime()) / DAY_MS) : null,
    total: runs.length,
    translations: listCourses().filter((c) => c.translatedFrom === course.id).length,
  };
}

// soft-deleted copies are named <courseId>-<ISO time with : and . as dashes>
const isCopyOf = (name: string, id: string) => name.startsWith(`${id}-`) && /^\d{4}-\d\d-\d\dT[\d-]+Z$/.test(name.slice(id.length + 1));

// Erases the course and what hangs on it. Usage and wallet history stay (money records). Each run is marked first, so the
// learner keeps their history with the course's title.
export function deleteForever(course: Course): void {
  const at = new Date().toISOString();
  for (const p of runsOf(course.id)) saveProgress({ ...p, courseRemoved: { title: course.title, icon: course.icon, color: course.color, at } });
  fs.rmSync(course.dir, { recursive: true, force: true });
  const softDeleted = path.join(dataDir(), 'deleted-courses');
  if (fs.existsSync(softDeleted)) for (const name of fs.readdirSync(softDeleted)) if (isCopyOf(name, course.id)) fs.rmSync(path.join(softDeleted, name), { recursive: true, force: true });
  removeCourseOwner(course.id);          // owner and team
  clearApproval(course.id);
  dropEstimate(course.id);
  setArchived(course.id, false, '');
  eraseFeedback(course.id);
  unassignCourse(course.id);
  deleteBuildsOf(course.id);
}
