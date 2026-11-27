import { signIn } from '../src/users.ts';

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
