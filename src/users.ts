import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir } from './paths.ts';
import { listCourses } from './courses.ts';
import { deleteEnrollment, listEnrollments, saveProgress } from './enrollment.ts';
import { listBuilds, saveBuild } from './builds.ts';
import { dropFromBusiness } from './business.ts';

export type Role = 'learner' | 'author' | 'admin';
export const ROLES: readonly Role[] = ['learner', 'author', 'admin'];

// Simple users, not authentication: a name + email kept in a cookie, so every learner's runs stay their own.
export type User = { id: string; name: string; email: string; createdAt: string; role: Role; blocked?: true; tokenAllowance?: number; courseLimit?: number; createLimit?: number };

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

// a user stored before groups existed: admin: true is an admin, an owner of a course is an author, anyone else a learner;
// the role is written back with the next save, which also drops the old admin field
type StoredUser = Omit<User, 'role'> & { role?: Role; admin?: true };

export function listUsers(): User[] {
  const stored = readJson<StoredUser[]>(usersFile(), []);
  const owners = new Set(Object.values(courseOwners()));
  return stored.map(({ admin, ...u }) => ({ ...u, role: u.role ?? (admin ? 'admin' : owners.has(u.id) ? 'author' : 'learner') }));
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
    role: users.length === 0 ? 'admin' : 'learner' };       // the first user of an install is its admin, everyone after is a learner
  writeJson(usersFile(), [...users, user]);
  if (users.length === 0) claimExisting(user.id);
  return user;
}

const saveUsers = (users: User[]) => writeJson(usersFile(), users);

// server start: an install without an admin (made before admins existed) gets its earliest user as admin
export function ensureAdmin(): void {
  const users = listUsers();
  if (!users.length || users.some((u) => u.role === 'admin')) return;
  const first = [...users].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  saveUsers(users.map((u) => u === first ? { ...u, role: 'admin' as const } : u));
}

export function setRole(userId: string, role: Role): void {
  const users = listUsers();
  if (role !== 'admin' && getUser(userId)?.role === 'admin' && users.filter((u) => u.role === 'admin').length === 1) throw new UserError(409, 'There must be at least one admin.');
  saveUsers(users.map((u) => u.id === userId ? { ...u, role } : u));
}

export function setBlocked(userId: string, on: boolean): void {
  if (on && getUser(userId)?.role === 'admin') throw new UserError(400, 'Make them a learner or author first.');
  saveUsers(listUsers().map((u) => {
    if (u.id !== userId) return u;
    const { blocked: _, ...rest } = u;
    return on ? { ...rest, blocked: true as const } : rest;
  }));
}

// a number overrides the default monthly allowance, null goes back to the default
export function setTokenAllowance(userId: string, allowance: number | null): void {
  saveUsers(listUsers().map((u) => {
    if (u.id !== userId) return u;
    const { tokenAllowance: _, ...rest } = u;
    return allowance === null ? rest : { ...rest, tokenAllowance: allowance };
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
  if (getUser(userId)?.role === 'admin' && listUsers().filter((u) => u.role === 'admin').length === 1) throw new UserError(409, 'There must be at least one admin.');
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

export function removeCourseOwner(courseId: string): void {
  const { [courseId]: _, ...rest } = courseOwners();
  writeJson(ownersFile(), rest);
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
