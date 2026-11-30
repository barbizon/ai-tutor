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

// the main page before sign-in, laid out like the brand board: a hero banner with the sign-in card, Aura's moods,
// and the feature band. Name + email, no password; afterwards the page the learner wanted opens.
const AURA_MOODS = [['teaching', 'Teaching'], ['thinking', 'Thinking'], ['challenging', 'Challenging'], ['evaluating', 'Evaluating'], ['celebrating', 'Celebrating']];
const FEATURES = [['course', 'Personalized curricula'], ['practice', 'Hands-on practice'], ['progress', 'Rigorous assessment'],
  ['review', 'Adaptive learning'], ['mastery', 'True mastery']];

function showEnter() {
  const name = el('input', { type: 'text', autocomplete: 'name', placeholder: 'Your name', required: true });
  const email = el('input', { type: 'email', autocomplete: 'email', placeholder: 'you@example.com', required: true });
  const code = el('input', { type: 'text', placeholder: 'XXXX-XXXX', autocomplete: 'off', spellcheck: false });
  const err = el('div', { class: 'error' });
  let planId = 'free';        // the plan picked in the strip below; 'free' = the free start
  const form = el('form', { class: 'enter-card land-form', onsubmit: async (ev) => {
    ev.preventDefault();
    err.textContent = '';
    try { currentUser = await api('/session', 'POST', { name: name.value, email: email.value, inviteCode: code.value, ...(planId !== 'free' ? { planId } : {}) }); route(); }
    catch (x) { err.textContent = x.message; }
  } },
    el('h1', {}, 'Welcome'),
    el('p', { class: 'muted' }, 'Enter your name and email to start learning.'),
    el('label', {}, 'Name', name), el('label', {}, 'Email', email),
    el('label', {}, el('span', {}, 'Team invite code ', el('span', { class: 'optional' }, '(optional)')), code), err,
    el('button', { class: 'primary', type: 'submit' }, 'Sign in'),
    el('p', { class: 'muted enter-note' }, 'No password needed. Your email is how we keep your progress.'));

  // the two courses added last, as plain lines under the tagline (public, no sign-in needed)
  // the description's first sentence, cut at a word to about 70 characters
  const shortDesc = (t, max = 70) => {
    const first = (t.match(/^.*?[.!?:](\s|$)/)?.[0] ?? t).trim().replace(/[.:]$/, '');
    return first.length <= max ? first : first.slice(0, max).replace(/\s+\S*$/, '') + '…';
  };
  const latest = el('div', { class: 'land-latest' });
  // courses in the browser's language (English when there are none); a badge only for a course in another language
  const browser = navigator.language.slice(0, 2).toLowerCase();
  fetch(`/api/latest-courses?lang=${encodeURIComponent(browser)}`).then((r) => r.ok ? r.json() : []).then((list) => {
    if (!list.length) return;
    latest.replaceChildren(el('span', { class: 'land-latest-label' }, 'Just added'),
      ...list.map((c) => el('p', {}, el('strong', {}, `${c.icon} ${c.title}`), c.language !== browser && ' ', c.language !== browser && Object.assign(chip(c.language.toUpperCase(), 'lang'), { title: languageName(c.language) }), ' — ', shortDesc(c.description), c.estimatedCredits ? ` · ≈${fmtCredits(c.estimatedCredits)} credits` : '')));
  }).catch(() => {});

  const hero = el('section', { class: 'land-hero' },
    el('div', { class: 'land-brand' },
      el('div', { class: 'brand-lockup' },
        el('img', { class: 'brand-mark-big', src: '/brand/animated-mark.svg', alt: 'Maestrivo logo', width: 150, height: 120 }),
        el('span', { class: 'brand-name' }, BRAND.name)),
      el('p', { class: 'tagline' }, BRAND.tagline, el('span', { class: 'tag-word' }, BRAND.tagWord)),
      el('div', { class: 'land-rule' }),
      el('p', { class: 'subline' }, BRAND.subline),
      latest),
    el('img', { class: 'land-aura', src: '/brand/aura/hero.png', alt: 'Aura, the Maestrivo mentor', width: 465, height: 407 }),
    form);

  const moods = el('section', { class: 'land-panel land-moods' },
    el('div', { class: 'land-moods-text' },
      el('h2', {}, 'Meet ', el('strong', {}, 'Aura')),
      el('p', { class: 'muted' }, 'A unique, living intelligence that guides, challenges and grows with you.')),
    el('div', { class: 'land-mood-list' }, ...AURA_MOODS.map(([file, label]) => el('figure', { class: 'land-mood' },
      el('img', { src: `/brand/aura/${file}.png`, alt: `Aura ${label.toLowerCase()}`, width: 84, height: 65 }),
      el('figcaption', {}, label)))));

  // plans: start free, then buy credits as you go (filled from the server, public)
  const plans = el('section', { class: 'land-plans', hidden: true });
  const hint = el('span', { class: 'estimate-line' });
  fetch('/api/public-plans').then((r) => r.ok ? r.json() : null).then((d) => {
    if (!d) return;
    plans.replaceChildren(
      el('div', { class: 'land-plans-text' }, el('h2', {}, 'Pay as you learn'),
        el('p', { class: 'muted' }, `Start free with ${d.freeCredits} credits. Reading and quick checks are always free; AI replies use credits.`)),
      el('div', { class: 'land-plan-pick' },
        el('div', { class: 'land-plan-list', role: 'radiogroup', 'aria-label': 'Plan' },
          ...[{ id: 'free', name: 'Free start', credits: d.freeCredits }, ...d.plans].map((p) => el('label', { class: 'land-plan' + (p.id === 'free' ? ' free' : '') },
            el('input', { type: 'radio', name: 'plan', value: p.id, checked: p.id === planId, onchange: () => { planId = p.id; hint.textContent = estimateSentence(p.credits, p.id === 'free' ? d.freeEstimates : p.estimates, d.repliesPerLesson); } }),
            el('strong', {}, p.name), el('span', { class: 'land-plan-credits' }, `${p.credits.toLocaleString('en')} credits`), el('span', { class: 'muted' }, p.id === 'free' ? 'on sign-up' : planPriceText(p))))),
        el('p', { class: 'land-plan-foot' }, hint, el('span', { class: 'muted land-plan-note' }, ' Already a member? Your credits stay as they are.'))));
    hint.textContent = estimateSentence(d.freeCredits, d.freeEstimates, d.repliesPerLesson);
    plans.hidden = false;
  }).catch(() => {});

  const band = el('section', { class: 'land-band' }, ...FEATURES.map(([ic, text]) => el('div', { class: 'land-feature' }, icon(ic, 30), el('span', {}, text))));

  root.classList.remove('in-console');
  app.replaceChildren(el('div', { class: 'land-page' }, hero, el('div', { class: 'land-row' }, plans, moods), band));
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
  const tk = location.hash.match(/^#\/task\/([\w-]+)\/([\w.-]+)\/([\w.-]+)$/);     // one graded task, answered again
  const wk = location.hash.match(/^#\/week\/([\w-]+)\/([\w.-]+)$/);     // the Week review of a finished lesson
  const screen = tk ? 'task' : wk ? 'week' : rv ? rv[1] : sm ? 'start' : am || atm ? 'admin' : ins ? 'insights' : cm ? 'course' : tm ? 'team' : location.hash.match(/^#\/(my|all|bin|archived|teams|profile|credits)$/)?.[1] ?? 'my';
  if (bm && !currentUser.canAuthor) { location.hash = '#/my'; return; }       // only Team Authors and admins have the Course builder
  if (bm) {
    try { await showBuilder(bm[1] ?? null); }
    catch (x) { showFailure(x); }
    return;
  }
  try { await (m ? showConsole(m[1], m[2] ?? null) : showCatalog(screen, tk ? tk.slice(1) : wk ? wk.slice(1) : rv?.[2] ?? sm?.[1] ?? ins?.[1] ?? cm?.[1] ?? tm?.[1] ?? atm?.[2], sm?.[2] ?? atm?.[1])); }
  catch (x) { showFailure(x); }
}
window.addEventListener('hashchange', route);
route();
