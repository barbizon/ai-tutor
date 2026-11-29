import crypto from 'node:crypto';
import path from 'node:path';
import { dataDir } from './paths.ts';
import { DEFAULT_LANGUAGE } from './languages.ts';
import type { Language } from './languages.ts';
import { changePerms, getUser, readJson, releaseTeamCourses, setPerms, TEAM_PERMS, writeJson } from './users.ts';

// A business (team) groups users: members see the courses the team admins assigned, team admins see their members' progress.
// A user is in at most one business. Who is a team admin is the user's teamAdmin permission, not stored here.
export type Business = {
  id: string; name: string; inviteCode: string;       // inviteCode: 8 raw characters, shown as XXXX-XXXX
  members: string[]; assigned: string[];
  joined: Record<string, string>;                      // userId -> when they joined
  language?: Language;                                 // the team's default course language, English when missing
  createdAt: string;
};

export class BusinessError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const file = () => path.join(dataDir(), 'businesses.json');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';     // no 0/O or 1/I

export const listBusinesses = () => readJson<Business[]>(file(), []);

function save(b: Business): void {
  writeJson(file(), listBusinesses().map((x) => x.id === b.id ? b : x));
}

export const adminsOf = (b: Business): string[] => b.members.filter((m) => getUser(m)?.perms.teamAdmin);

export const businessOf = (userId: string): Business | null => listBusinesses().find((b) => b.members.includes(userId)) ?? null;

export const formatCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

function newCode(): string {
  const taken = new Set(listBusinesses().map((b) => b.inviteCode));
  for (;;) {
    const code = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    if (!taken.has(code)) return code;
  }
}

export function businessByCode(code: string): Business {
  const b = listBusinesses().find((x) => x.inviteCode === normalizeCode(code));
  if (!b) throw new BusinessError(404, 'That invite code was not found. Check it and try again.');
  return b;
}

function requireFree(userId: string): void {
  if (businessOf(userId)) throw new BusinessError(409, 'You are already in a team.');
}

export function createBusiness(name: string, userId: string): Business {
  requireFree(userId);
  const now = new Date().toISOString();
  const b: Business = { id: crypto.randomBytes(5).toString('hex'), name: name.trim(), inviteCode: newCode(), members: [userId],
    assigned: [], joined: { [userId]: now }, createdAt: now };
  writeJson(file(), [...listBusinesses(), b]);
  changePerms(userId, ['teamAdmin', 'teamLearner', 'teamAuthor']);
  return b;
}

export function joinBusiness(code: string, userId: string): Business {
  const b = businessByCode(code);
  requireFree(userId);
  const joined = { ...b, members: [...b.members, userId], joined: { ...b.joined, [userId]: new Date().toISOString() } };
  save(joined);
  changePerms(userId, ['teamLearner']);
  return joined;
}

function withoutMember(b: Business, userId: string): Business {
  const { [userId]: _, ...joined } = b.joined;
  return { ...b, members: b.members.filter((m) => m !== userId), joined };
}

export function leaveBusiness(userId: string): void {
  const b = businessOf(userId);
  if (!b) throw new BusinessError(404, 'You are not in a team.');
  if (b.members.length === 1) return deleteBusiness(b);
  if (adminsOf(b).length === 1 && adminsOf(b)[0] === userId) throw new BusinessError(409, 'You are the only Team admin. Make another member a Team admin before you leave.');
  save(withoutMember(b, userId));
  changePerms(userId, [], [...TEAM_PERMS]);
}

export function removeMember(b: Business, userId: string): void {
  save(withoutMember(b, userId));
  changePerms(userId, [], [...TEAM_PERMS]);
}

export function resetCode(b: Business): Business {
  const next = { ...b, inviteCode: newCode() };
  save(next);
  return next;
}

export function setAssigned(b: Business, courseIds: string[]): void {
  save({ ...b, assigned: [...new Set(courseIds)] });
}

export const teamLanguage = (b: Business): Language => b.language ?? DEFAULT_LANGUAGE;

export function setTeamLanguage(b: Business, language: Language): void {
  save({ ...b, language });
}

export const getBusiness = (id: string): Business | null => listBusinesses().find((b) => b.id === id) ?? null;

export function renameBusiness(b: Business, name: string): void {
  save({ ...b, name: name.trim() });
}

// the team's courses become public and its members lose their team permissions
export function deleteBusiness(b: Business): void {
  writeJson(file(), listBusinesses().filter((x) => x.id !== b.id));
  releaseTeamCourses(b.id);
  for (const m of b.members) changePerms(m, [], [...TEAM_PERMS]);
}

// a user is being deleted: they leave their company; an empty one goes, a company left without a Team Admin gets its earliest member
export function dropFromBusiness(userId: string): void {
  const b = businessOf(userId);
  if (!b) return;
  if (b.members.length === 1) return deleteBusiness(b);
  const next = withoutMember(b, userId);
  save(next);
  if (!adminsOf(next).length) changePerms([...next.members].sort((x, y) => (next.joined[x] ?? '').localeCompare(next.joined[y] ?? ''))[0], ['teamAdmin']);
}

// a Team Admin or the platform Admin sets a member's team perms
export function setMemberPerms(b: Business, userId: string, perms: { teamLearner?: boolean; teamAuthor?: boolean; teamAdmin?: boolean }): void {
  const u = getUser(userId)!;
  setPerms(userId, { ...u.perms, teamLearner: perms.teamLearner ? true : undefined, teamAuthor: perms.teamAuthor ? true : undefined, teamAdmin: perms.teamAdmin ? true : undefined }, u.admin === true);
}

// the course is deleted forever: no team has it assigned any more
export function unassignCourse(courseId: string): void {
  for (const b of listBusinesses()) if (b.assigned.includes(courseId)) save({ ...b, assigned: b.assigned.filter((id) => id !== courseId) });
}
