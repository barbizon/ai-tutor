import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir } from './paths.ts';
import { listCourses } from './courses.ts';
import { listEnrollments, saveProgress } from './enrollment.ts';
import { listBuilds, saveBuild } from './builds.ts';

// Simple users, not authentication: a name + email kept in a cookie, so every learner's runs stay their own.
export type User = { id: string; name: string; email: string; createdAt: string };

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

export function listUsers(): User[] {
  return readJson<User[]>(usersFile(), []);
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
  const user: User = { id: crypto.randomBytes(5).toString('hex'), name: name.trim(), email: key, createdAt: new Date().toISOString() };
  writeJson(usersFile(), [...users, user]);
  if (users.length === 0) claimExisting(user.id);
  return user;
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

export function userFromCookie(header: string | undefined): User | null {
  const m = (header ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return getUser(m?.[1]);
}
