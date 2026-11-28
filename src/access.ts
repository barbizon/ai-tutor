import { runsOf } from './enrollment.ts';
import { businessOf } from './business.ts';
import { courseOwners, courseTeams, teamPermsOf } from './users.ts';
import type { Perms, User } from './users.ts';
import { approvals, clearApproval, markPending } from './approvals.ts';

// What a user may see and do. Team permissions only count while the user is in a team; Admin overrides everything.
const isAdmin = (u: User) => u.admin === true;

// the user's permissions as they apply now: team ones only inside a team
export const effectivePerms = (u: User): Perms => ({ ...(u.perms.learner ? { learner: true as const } : {}), ...(businessOf(u.id) ? teamPermsOf(u) : {}) });

export const canAuthor = (u: User) => isAdmin(u) || !!effectivePerms(u).teamAuthor;
export const isTeamAdmin = (u: User) => !!effectivePerms(u).teamAdmin;

// the team a user's new course belongs to: none (public) for a platform Admin
export const newCourseTeam = (u: User): string | null => (isAdmin(u) ? null : businessOf(u.id)?.id ?? null);

// the courses open to the user: public with Learner, their team's with Team Learner, their own with Team Author
export function visibility(u: User): (courseId: string) => boolean {
  if (isAdmin(u)) return () => true;
  const team = businessOf(u.id)?.id;
  const perms = effectivePerms(u);
  const teams = courseTeams();
  const owners = courseOwners();
  const waiting = approvals();
  return (id) => {
    const t = teams[id];
    // a course that is not approved (yet) is open only to its author and to whoever approves it
    if (waiting[id]) return owners[id] === u.id || canApprove(u, id);
    return (t ? !!perms.teamLearner && t === team : !!perms.learner) || (!!perms.teamAuthor && owners[id] === u.id);
  };
}

export const canSee = (u: User, courseId: string) => visibility(u)(courseId);

// a hidden course still opens for someone who already has a run of it
export const canOpen = (u: User, courseId: string) => canSee(u, courseId) || runsOf(courseId, u.id).length > 0;

// edit, archive, delete, insights, download, fill-steps, revise: the Team Author's own courses, every course for an Admin
export const canManage = (u: User, courseId: string) => isAdmin(u) || (!!effectivePerms(u).teamAuthor && courseOwners()[courseId] === u.id);

// approve or reject a waiting course: a platform Admin any, a Team Admin the courses of their own team (public ones never)
export function canApprove(u: User, courseId: string): boolean {
  if (isAdmin(u)) return true;
  const team = courseTeams()[courseId];
  return !!team && isTeamAdmin(u) && businessOf(u.id)?.id === team;
}

// a course just published or replaced by `u`: an Admin's, or a Team Admin's own team course, is approved at once, the rest wait
export function submitCourse(u: User, courseId: string): void {
  if (canApprove(u, courseId)) clearApproval(courseId);
  else markPending(courseId);
}

// an update of an approved course needs nothing; one of a waiting or rejected course goes through submitCourse again
export function resubmitCourse(u: User, courseId: string): void {
  if (approvals()[courseId]) submitCourse(u, courseId);
}
