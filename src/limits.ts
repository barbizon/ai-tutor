import { listBuilds } from './builds.ts';
import { listEnrollments } from './enrollment.ts';
import { getSettings } from './settings.ts';
import { courseOwners } from './users.ts';
import type { User } from './users.ts';

// Course limits set by the admin. null = no limit, 0 = none allowed. Admins have no limits.

// how many courses of other people the user may take (a learner: any course)
export function courseLimitOf(u: User): number | null {
  if (u.role === 'admin') return null;
  return u.courseLimit ?? (u.role === 'author' ? getSettings().authorCourseLimit : getSettings().learnerCourseLimit);
}

// how many courses an author may create
export function createLimitOf(u: User): number | null {
  if (u.role === 'admin') return null;
  return u.createLimit ?? getSettings().authorCreateLimit;
}

// the courses the user takes that count: live or completed runs (not in the recycle bin), never their own courses
function takenCourses(u: User): Set<string> {
  const owners = courseOwners();
  return new Set(listEnrollments().filter((p) => p.userId === u.id && !p.binnedAt && owners[p.courseId] !== u.id).map((p) => p.courseId));
}

export type LimitError = { status: number; error: 'course-limit' | 'create-limit'; limit: number; other: boolean };

// a new run of a course: refused when it is a new course for the user and they are at their limit
export function checkCourseLimit(u: User, courseId: string): LimitError | null {
  const limit = courseLimitOf(u);
  if (limit === null || courseOwners()[courseId] === u.id) return null;
  const taken = takenCourses(u);
  return taken.has(courseId) || taken.size < limit ? null : { status: 409, error: 'course-limit', limit, other: u.role === 'author' };
}

// the courses an author owns plus their unpublished new-course builds
export function createdCount(u: User): number {
  return Object.values(courseOwners()).filter((o) => o === u.id).length
    + listBuilds().filter((b) => b.userId === u.id && b.kind === 'new' && b.phase !== 'published').length;
}

export function checkCreateLimit(u: User): LimitError | null {
  const limit = createLimitOf(u);
  return limit === null || createdCount(u) < limit ? null : { status: 403, error: 'create-limit', limit, other: false };
}
