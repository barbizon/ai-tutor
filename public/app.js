const app = document.getElementById('app');

/* ---------- router ---------- */
// the console owns a running AI session: stop it whenever the learner leaves
let activeConsole = null;
let activeBuilder = null;    // leave() of the open builder page: stops an interview turn, ends polling
let stopTracking = null;     // stops the on-screen time heartbeat of the open console
let consoleView = null;      // switches the open console between the chat and a lesson record without leaving it
window.addEventListener('pagehide', () => {
  if (stopTracking) { stopTracking(); stopTracking = null; }
  if (activeConsole) navigator.sendBeacon(`/api/enrollments/${activeConsole}/stop`);
});

// the enter page: name + email, no password; afterwards the page the learner wanted opens
function showEnter() {
  const name = el('input', { type: 'text', autocomplete: 'name', placeholder: 'Your name', required: true });
  const email = el('input', { type: 'email', autocomplete: 'email', placeholder: 'you@example.com', required: true });
  const code = el('input', { type: 'text', placeholder: 'XXXX-XXXX', autocomplete: 'off', spellcheck: false });
  const err = el('div', { class: 'error' });
  const form = el('form', { class: 'enter-card welcome', onsubmit: async (ev) => {
    ev.preventDefault();
    err.textContent = '';
    try { currentUser = await api('/session', 'POST', { name: name.value, email: email.value, inviteCode: code.value }); route(); }
    catch (x) { err.textContent = x.message; }
  } },
    el('div', { class: 'welcome-brand' },
      el('div', { class: 'brand-lockup' },
        el('img', { class: 'brand-mark-big', src: '/brand/animated-mark.svg', alt: 'Maestrivo logo', width: 150, height: 120 }),
        el('span', { class: 'brand-name' }, BRAND.name)),
      el('p', { class: 'tagline' }, BRAND.tagline, el('span', { class: 'tag-word' }, BRAND.tagWord)),
      el('p', { class: 'muted subline' }, BRAND.subline),
      el('img', { class: 'aura-hero', src: '/brand/aura/hero.png', alt: 'Aura, the Maestrivo mentor', width: 160, height: 140 })),
    el('div', { class: 'welcome-form' },
      el('h1', {}, 'Welcome'),
      el('p', { class: 'muted' }, 'Tell us who you are to start learning.'),
      el('label', {}, 'Name', name), el('label', {}, 'Email', email),
      el('label', {}, el('span', {}, 'Company invite code ', el('span', { class: 'optional' }, '(optional)')), code), err,
      el('button', { class: 'primary', type: 'submit' }, 'Continue'),
      el('p', { class: 'muted enter-note' }, 'No password — your email just keeps your progress yours.')));
  root.classList.remove('in-console');
  app.replaceChildren(el('div', { class: 'enter-page' }, form));
  name.focus();
}

// a blocked account sees only this page
function showBlocked() {
  root.classList.remove('in-console');
  app.replaceChildren(el('div', { class: 'enter-page' }, el('div', { class: 'enter-card' },
    wordmark(),
    el('h1', {}, 'Account blocked'), el('p', { class: 'muted' }, BLOCKED_TEXT),
    el('button', { class: 'primary', onclick: logOff }, 'Log off'))));
}

// a failed page load: sign in again, the blocked page, or the message
function showFailure(x) {
  if (x.noUser) showEnter();
  else if (x.blocked) showBlocked();
  else app.replaceChildren(el('div', { class: 'content error' }, x.message));
}

async function logOff() {
  await api('/session', 'DELETE');
  currentUser = null;
  currentBusiness = null;
  route();
}

async function route() {
  if (!currentUser) {
    try { currentUser = await api('/session'); } catch (x) { return x.blocked ? showBlocked() : showEnter(); }
  }
  try { currentBusiness = await api('/business'); } catch (x) { if (x.noUser || x.blocked) return showFailure(x); }
  if (activeBuilder) { const leave = activeBuilder; activeBuilder = null; await leave(); }
  const bm = location.hash.match(/^#\/builder(?:\/([\w-]+))?$/);
  const m = location.hash.match(/^#\/run\/([\w-]+)(?:\/item\/([\w.-]+))?$/);
  // moving between the chat and a record stays in the console: the AI session keeps running
  if (m && activeConsole === m[1] && consoleView) { await consoleView(m[2] ?? null); return; }
  if (activeConsole) {
    const id = activeConsole;
    activeConsole = null;
    consoleView = null;
    if (stopTracking) { stopTracking(); stopTracking = null; }
    try { await api(`/enrollments/${id}/stop`, 'POST'); } catch { /* the page still has to move on */ }
  }
  hideTip();
  root.classList.remove('in-console');
  document.getElementById('scores-pop')?.remove();
  const ins = location.hash.match(/^#\/insights(?:\/([\w-]*))?$/);
  const cm = location.hash.match(/^#\/course\/([\w-]+)$/);
  const tm = location.hash.match(/^#\/team(?:\/([\w-]+))?$/);
  const am = location.hash.match(/^#\/admin$/);
  const sm = location.hash.match(/^#\/start\/([\w-]+)(?:\/([\w-]+))?$/);     // the start page of a course, or the pass mark of one run
  const atm = location.hash.match(/^#\/team\/c\/([\w-]+)(?:\/([\w-]+))?$/);     // a company's Team page, for platform admins
  const rv = location.hash.match(/^#\/(review|certificate)\/([\w-]+)$/);
  const screen = rv ? rv[1] : sm ? 'start' : am || atm ? 'admin' : ins ? 'insights' : cm ? 'course' : tm ? 'team' : location.hash.match(/^#\/(my|all|bin|archived)$/)?.[1] ?? 'my';
  if (bm) {
    try { await showBuilder(bm[1] ?? null); }
    catch (x) { showFailure(x); }
    return;
  }
  try { await (m ? showConsole(m[1], m[2] ?? null) : showCatalog(screen, rv?.[2] ?? sm?.[1] ?? ins?.[1] ?? cm?.[1] ?? tm?.[1] ?? atm?.[2], sm?.[2] ?? atm?.[1])); }
  catch (x) { showFailure(x); }
}
window.addEventListener('hashchange', route);
route();
