import path from 'node:path';
import { dataDir } from './paths.ts';
import { listCourses } from './courses.ts';
import { getBusiness } from './business.ts';
import { courseOwners, courseTeams, getUser, readJson, writeJson } from './users.ts';

// A new course waits for approval before anyone else sees it. A course missing from course-approvals.json is approved,
// so every course that existed before approvals is approved.
export type Approval = { status: 'pending' | 'rejected'; by?: string; at: string; reason?: string };
type Approvals = Record<string, Approval>;

const file = () => path.join(dataDir(), 'course-approvals.json');
export const approvals = () => readJson<Approvals>(file(), {});

const put = (courseId: string, entry: Approval | null): void => {
  const { [courseId]: _, ...rest } = approvals();
  writeJson(file(), entry ? { ...rest, [courseId]: entry } : rest);
};

export const markPending = (courseId: string): void => put(courseId, { status: 'pending', at: new Date().toISOString() });
export const clearApproval = (courseId: string): void => put(courseId, null);
export const markRejected = (courseId: string, by: string, reason: string): void =>
  put(courseId, { status: 'rejected', by, at: new Date().toISOString(), ...(reason ? { reason } : {}) });

// the pending courses (optionally only one team's), oldest first
export function pendingJson(teamId?: string) {
  const entries = approvals();
  const owners = courseOwners();
  const teams = courseTeams();
  return listCourses().filter((c) => entries[c.id]?.status === 'pending' && (teamId === undefined || teams[c.id] === teamId))
    .map((c) => ({ courseId: c.id, title: c.title, icon: c.icon, author: getUser(owners[c.id])?.name ?? '',
      team: teams[c.id] ? { id: teams[c.id], name: getBusiness(teams[c.id])?.name ?? '' } : null, at: entries[c.id].at }))
    .sort((a, b) => a.at.localeCompare(b.at));
}
