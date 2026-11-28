import { changePerms, signIn } from '../src/users.ts';
import { createBusiness, joinBusiness, listBusinesses } from '../src/business.ts';
import { gift } from '../src/credits.ts';

// Signs a test user in and makes every fetch() to `base` carry their cookie, so route tests need no per-call headers.
// Call it after AI_TUTOR_DATA and the courses are set: the first user owns every existing course.
export function signedIn(base: string, email = 'test@example.com') {
  const user = signIn('Test User', email);
  const real = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    if (String(input).startsWith(base)) headers.set('cookie', `ai_tutor_user=${user.id}`);
    return real(input, { ...init, headers });
  };
  return user;
}

// a Team Author needs a team, so the authors of a test file share one
export function makeAuthor(userId: string): void {
  const team = listBusinesses()[0];
  if (!team) { gift({ teamId: createBusiness('Authors', userId).id }, 1000); return; }       // a team starts with no credits
  joinBusiness(team.inviteCode, userId);
  changePerms(userId, ['teamAuthor']);
}
