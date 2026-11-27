import crypto from 'node:crypto';
import path from 'node:path';
import { dataDir } from './paths.ts';
import { readJson, writeJson } from './users.ts';

// A business groups users: members see the courses the admins assigned, admins see their members' progress.
// A user is in at most one business (admins are members too).
export type Business = {
  id: string; name: string; inviteCode: string;       // inviteCode: 8 raw characters, shown as XXXX-XXXX
  admins: string[]; members: string[]; assigned: string[];
  joined: Record<string, string>;                      // userId -> when they joined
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
  if (!b) throw new BusinessError(404, 'invite code not found');
  return b;
}

function requireFree(userId: string): void {
  if (businessOf(userId)) throw new BusinessError(409, 'already in a company');
}

export function createBusiness(name: string, userId: string): Business {
  requireFree(userId);
  const now = new Date().toISOString();
  const b: Business = { id: crypto.randomBytes(5).toString('hex'), name: name.trim(), inviteCode: newCode(), admins: [userId], members: [userId],
    assigned: [], joined: { [userId]: now }, createdAt: now };
  writeJson(file(), [...listBusinesses(), b]);
  return b;
}

export function joinBusiness(code: string, userId: string): Business {
  const b = businessByCode(code);
  requireFree(userId);
  const joined = { ...b, members: [...b.members, userId], joined: { ...b.joined, [userId]: new Date().toISOString() } };
  save(joined);
  return joined;
}

function withoutMember(b: Business, userId: string): Business {
  const { [userId]: _, ...joined } = b.joined;
  return { ...b, members: b.members.filter((m) => m !== userId), admins: b.admins.filter((a) => a !== userId), joined };
}

export function leaveBusiness(userId: string): void {
  const b = businessOf(userId);
  if (!b) throw new BusinessError(404, 'not in a company');
  if (b.members.length === 1) return writeJson(file(), listBusinesses().filter((x) => x.id !== b.id));
  if (b.admins.length === 1 && b.admins[0] === userId) throw new BusinessError(409, 'You are the only admin: make another member an admin before you leave.');
  save(withoutMember(b, userId));
}

export function removeMember(b: Business, userId: string): void {
  save(withoutMember(b, userId));
}

export function makeAdmin(b: Business, userId: string): void {
  if (!b.admins.includes(userId)) save({ ...b, admins: [...b.admins, userId] });
}

export function resetCode(b: Business): Business {
  const next = { ...b, inviteCode: newCode() };
  save(next);
  return next;
}

export function setAssigned(b: Business, courseIds: string[]): void {
  save({ ...b, assigned: [...new Set(courseIds)] });
}

export const getBusiness = (id: string): Business | null => listBusinesses().find((b) => b.id === id) ?? null;

export function renameBusiness(b: Business, name: string): void {
  save({ ...b, name: name.trim() });
}

export function deleteBusiness(b: Business): void {
  writeJson(file(), listBusinesses().filter((x) => x.id !== b.id));
}

// a user is being deleted: they leave their company; an empty one goes, a company left without an admin gets its earliest member
export function dropFromBusiness(userId: string): void {
  const b = businessOf(userId);
  if (!b) return;
  if (b.members.length === 1) return deleteBusiness(b);
  const next = withoutMember(b, userId);
  if (!next.admins.length) next.admins = [[...next.members].sort((x, y) => (next.joined[x] ?? '').localeCompare(next.joined[y] ?? ''))[0]];
  save(next);
}
