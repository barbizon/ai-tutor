import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir } from './paths.ts';
import { listCourses } from './courses.ts';
import { deleteEnrollment, listEnrollments, saveProgress } from './enrollment.ts';
import { listBuilds, saveBuild } from './builds.ts';
import { businessOf, dropFromBusiness, teamLanguage } from './business.ts';
import { DEFAULT_LANGUAGE, isLanguage } from './languages.ts';
import type { Language } from './languages.ts';

// Permissions combine. Learner is platform-wide; the team ones mean the user's own team and are ignored while they have none.
// admin stands alone: it overrides the rest.
export type Perm = 'learner' | 'teamLearner' | 'teamAuthor' | 'teamAdmin';
export const PERMS: readonly Perm[] = ['learner', 'teamLearner', 'teamAuthor', 'teamAdmin'];
export const TEAM_PERMS: readonly Perm[] = ['teamLearner', 'teamAuthor', 'teamAdmin'];
export type Perms = { [P in Perm]?: true };

// Simple users, not authentication: a name + email kept in a cookie, so every learner's runs stay their own.
export type User = { id: string; name: string; email: string; createdAt: string; perms: Perms; admin?: true; blocked?: true; courseLimit?: number; createLimit?: number;
  plan?: string;        // 'Free start' or the name of the plan chosen at sign-up or last approved
  courseLanguage?: Language };    // which courses the catalog shows; set on first read (see courseLanguageOf)

export class UserError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export const COOKIE = 'ai_tutor_user';

const usersFile = () => path.join(dataDir(), 'users.json');
const ownersFile = () => path.join(dataDir(), 'course-owners.json');

export function readJson<T>(p: string, fallback: T): T {
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) as T : fallback;
}

export function writeJson(p: string, v: unknown): void {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2));
}

// a user stored before permissions existed has a role (or admin: true) instead of perms: everyone is a learner, a team member
// a team learner, a business admin a team admin, a course owner in a team a team author; the perms are written with the next save
type StoredUser = Omit<User, 'perms'> & { perms?: Perms; role?: string };
type StoredBusiness = { members: string[]; admins?: string[] };

function migrate(u: StoredUser, teams: StoredBusiness[], owners: Set<string>): User {
  const { role, ...rest } = u;
  const admin = u.admin === true || role === 'admin';
  const { admin: _, ...plain } = rest;
  if (u.perms) return { ...plain, perms: u.perms, ...(admin ? { admin: true as const } : {}) };
  const team = teams.find((t) => t.members.includes(u.id));
  const perms: Perms = { learner: true };
  if (team) perms.teamLearner = true;
  if (team?.admins?.includes(u.id)) perms.teamAdmin = true;
  if (team && owners.has(u.id)) perms.teamAuthor = true;
  return { ...plain, perms, ...(admin ? { admin: true as const } : {}) };
}

export function listUsers(): User[] {
  const stored = readJson<StoredUser[]>(usersFile(), []);
  const teams = readJson<StoredBusiness[]>(path.join(dataDir(), 'businesses.json'), []);
  const owners = new Set(Object.values(courseOwners()));
  return stored.map((u) => migrate(u, teams, owners));
}

export function getUser(id: string | undefined): User | null {
  return id ? listUsers().find((u) => u.id === id) ?? null : null;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// a new email creates a user, a known one signs in as the stored user (its name is kept)
export function signIn(name: string, email: string): User {
  const users = listUsers();
  const key = normalizeEmail(email);
  const known = users.find((u) => u.email === key);
  if (known) return known;
  const user: User = { id: crypto.randomBytes(5).toString('hex'), name: name.trim(), email: key, createdAt: new Date().toISOString(),
    perms: { learner: true }, ...(users.length === 0 ? { admin: true as const } : {}) };       // the first user of an install is its admin, everyone after is a learner
  writeJson(usersFile(), [...users, user]);
  if (users.length === 0) claimExisting(user.id);
  return user;
}

const saveUsers = (users: User[]) => writeJson(usersFile(), users);

export function setUserPlan(userId: string, plan: string): void {
  saveUsers(listUsers().map((u) => u.id === userId ? { ...u, plan } : u));
}

// The user's course language. Unset: the team's, else the browser's when it is one of ours, else English; saved on the first read
// so a later change of team or browser does not move it. `acceptLanguage` is the Accept-Language header (its first tag is navigator.language).
export function courseLanguageOf(u: User, acceptLanguage?: string): Language {
  if (u.courseLanguage) return u.courseLanguage;
  const team = businessOf(u.id);
  const browser = (acceptLanguage ?? '').split(',')[0].trim().slice(0, 2).toLowerCase();
  const lang = team ? teamLanguage(team) : isLanguage(browser) ? browser : DEFAULT_LANGUAGE;
  setCourseLanguage(u.id, lang);
  return lang;
}

export function setCourseLanguage(userId: string, courseLanguage: Language): void {
  saveUsers(listUsers().map((u) => u.id === userId ? { ...u, courseLanguage } : u));
}

// server start: an install without an admin (made before admins existed) gets its earliest user as admin
export function ensureAdmin(): void {
  const users = listUsers();
  if (!users.length || users.some((u) => u.admin)) return;
  const first = [...users].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  saveUsers(users.map((u) => u === first ? { ...u, admin: true as const } : u));
}

// the team perms a user has only count inside a team
export const teamPermsOf = (u: User): Perms => ({ ...(u.perms.teamLearner ? { teamLearner: true as const } : {}), ...(u.perms.teamAuthor ? { teamAuthor: true as const } : {}), ...(u.perms.teamAdmin ? { teamAdmin: true as const } : {}) });

// replaces the user's permissions; team perms of someone without a team are dropped, a team keeps a Team Admin, the platform an Admin
export function setPerms(userId: string, perms: Perms, admin: boolean): void {
  const users = listUsers();
  const user = users.find((u) => u.id === userId)!;
  const team = businessOf(userId);
  const next: Perms = {};
  for (const p of PERMS) if (perms[p] && (p === 'learner' || team)) next[p] = true;
  if (!admin && user.admin && users.filter((u) => u.admin).length === 1) throw new UserError(409, 'There must be at least one admin.');
  if (team && user.perms.teamAdmin && !next.teamAdmin && !team.members.some((m) => m !== userId && getUser(m)?.perms.teamAdmin)) throw new UserError(409, 'A team needs at least one Team admin.');
  saveUsers(users.map((u) => {
    if (u.id !== userId) return u;
    const { admin: _, ...rest } = u;
    return { ...rest, perms: next, ...(admin ? { admin: true as const } : {}) };
  }));
}

// adds or removes some perms, leaving the others; for joining, creating and leaving a team
export function changePerms(userId: string, add: Perm[], remove: Perm[] = []): void {
  saveUsers(listUsers().map((u) => {
    if (u.id !== userId) return u;
    const perms = { ...u.perms };
    for (const p of remove) delete perms[p];
    for (const p of add) perms[p] = true;
    return { ...u, perms };
  }));
}

export function setBlocked(userId: string, on: boolean): void {
  if (on && getUser(userId)?.admin) throw new UserError(400, 'Take their admin permission away first.');
  saveUsers(listUsers().map((u) => {
    if (u.id !== userId) return u;
    const { blocked: _, ...rest } = u;
    return on ? { ...rest, blocked: true as const } : rest;
  }));
}

// numbers override the default course limits (0 = none allowed), null goes back to the default
export function setLimits(userId: string, courseLimit: number | null, createLimit: number | null): void {
  saveUsers(listUsers().map((u) => {
    if (u.id !== userId) return u;
    const { courseLimit: _, createLimit: __, ...rest } = u;
    return { ...rest, ...(courseLimit === null ? {} : { courseLimit }), ...(createLimit === null ? {} : { createLimit }) };
  }));
}

export function renameUser(userId: string, name: string): void {
  saveUsers(listUsers().map((u) => u.id === userId ? { ...u, name: name.trim() } : u));
}

// removes the user and their runs; their courses and builds pass to the acting admin
export function deleteUser(userId: string, actingAdminId: string): void {
  if (userId === actingAdminId) throw new UserError(400, 'You cannot delete yourself.');
  if (getUser(userId)?.admin && listUsers().filter((u) => u.admin).length === 1) throw new UserError(409, 'There must be at least one admin.');
  for (const p of listEnrollments()) if (p.userId === userId) deleteEnrollment(p.id);
  for (const b of listBuilds()) if (b.userId === userId) saveBuild({ ...b, userId: actingAdminId });
  const owners = courseOwners();
  for (const id of Object.keys(owners)) if (owners[id] === userId) owners[id] = actingAdminId;
  writeJson(ownersFile(), owners);
  dropFromBusiness(userId);
  saveUsers(listUsers().filter((u) => u.id !== userId));
}

// the first user takes over everything that was created before users existed
function claimExisting(userId: string): void {
  for (const p of listEnrollments()) if (!p.userId) saveProgress({ ...p, userId });
  for (const b of listBuilds()) if (!b.userId) saveBuild({ ...b, userId });
  const owners = courseOwners();
  for (const c of listCourses()) owners[c.id] ??= userId;
  writeJson(ownersFile(), owners);
}

export function courseOwners(): Record<string, string> {
  return readJson<Record<string, string>>(ownersFile(), {});
}

export function setCourseOwner(courseId: string, userId: string): void {
  writeJson(ownersFile(), { ...courseOwners(), [courseId]: userId });
}

// course-teams.json: courseId -> team id; a course missing there is public
const teamsFile = () => path.join(dataDir(), 'course-teams.json');
export const courseTeams = () => readJson<Record<string, string>>(teamsFile(), {});

export function setCourseTeam(courseId: string, teamId: string | null): void {
  const { [courseId]: _, ...rest } = courseTeams();
  writeJson(teamsFile(), teamId ? { ...rest, [courseId]: teamId } : rest);
}

// the team is gone: its courses become public
export function releaseTeamCourses(teamId: string): void {
  const rest = Object.fromEntries(Object.entries(courseTeams()).filter(([, t]) => t !== teamId));
  writeJson(teamsFile(), rest);
}

export function removeCourseOwner(courseId: string): void {
  const { [courseId]: _, ...rest } = courseOwners();
  writeJson(ownersFile(), rest);
  setCourseTeam(courseId, null);
}

// archived courses are hidden from the catalog; runs already started keep working
export type Archived = Record<string, { by: string; at: string }>;
const archivedFile = () => path.join(dataDir(), 'archived-courses.json');
export const archivedCourses = () => readJson<Archived>(archivedFile(), {});

export function setArchived(courseId: string, on: boolean, userId: string): void {
  const { [courseId]: _, ...rest } = archivedCourses();
  writeJson(archivedFile(), on ? { ...rest, [courseId]: { by: userId, at: new Date().toISOString() } } : rest);
}

export function userFromCookie(header: string | undefined): User | null {
  const m = (header ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return getUser(m?.[1]);
}
