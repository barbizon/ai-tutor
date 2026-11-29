import { listEnrollments } from './enrollment.ts';
import { adminsOf, businessOf, formatCode, listBusinesses, teamLanguage } from './business.ts';
import { canAuthor, effectivePerms } from './access.ts';
import type { Business } from './business.ts';
import { teamCredits, userCredits } from './credits.ts';
import { courseLimitOf, createLimitOf } from './limits.ts';
import { courseOwners, getUser, listUsers } from './users.ts';

// platform admin: everyone and every company, for the Admin page
export function usersJson() {
  const owners = Object.values(courseOwners());
  const runs = listEnrollments();
  return listUsers().map((u) => {
    const mine = runs.filter((p) => p.userId === u.id);
    return {
      id: u.id, name: u.name, email: u.email, perms: effectivePerms(u), admin: u.admin === true, blocked: u.blocked === true, company: businessOf(u.id)?.name ?? null,
      courseLimit: courseLimitOf(u), createLimit: canAuthor(u) ? createLimitOf(u) : null, credits: userCredits(u),
      coursesCreated: owners.filter((o) => o === u.id).length, runs: mine.length,
      lastActive: mine.map((p) => p.lastActivityAt).sort().at(-1) ?? null,
    };
  });
}

export const companiesJson = () => listBusinesses().map((b) => companyJson(b));

export function companyJson(b: Business) {
  return {
    id: b.id, name: b.name, language: teamLanguage(b), members: b.members.length, admins: adminsOf(b).map((id) => getUser(id)?.name ?? ''),
    inviteCode: formatCode(b.inviteCode), createdAt: b.createdAt, credits: teamCredits(b.id).balance,
  };
}
