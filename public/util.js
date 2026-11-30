function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node[k] = v;
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

// the signed-in user { id, name, email }; the router loads it and shows the enter page when there is none
let currentUser = null;
// the user's company { id, name, role, inviteCode?, assigned } or null; the router reloads it on every navigation
let currentBusiness = null;

// the Maestrivo logo: the ribbon-M mark and the name (the name hides in the thin rail, the mark stays)
const BRAND = { name: 'Maestrivo', tagline: 'Don\u2019t just learn. ', tagWord: 'Master.', subline: 'Your personal AI mentor for true mastery.' };
function wordmark(animated = false) {
  return el('div', { class: 'wordmark' },
    el('img', { class: 'brand-mark', src: animated ? '/brand/animated-mark.svg' : '/brand/mark-light.svg', alt: '', width: 150, height: 120 }),
    el('span', { class: 'wordmark-text' }, BRAND.name));
}

// The brand's line icons (24x24, stroke follows the text colour, so they work on the active nav item and in dark mode).
// home, book, course, practice, assessment, mastery, progress, review, target, profile come from the brand pack;
// trash, archive and shield are drawn in the same style for places the pack has no icon.
const BRAND_ICONS = {
  home: 'M3 10L12 3l9 7v11h-6v-7H9v7H3z',
  book: 'M12 5Q7 2 2 4v15q5-2 10 1q5-3 10-1V4q-5-2-10 1v15',
  course: 'M2 8l10-5 10 5-10 5z M6 10v7q6 5 12 0v-7',
  practice: 'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 3l-4 18',
  assessment: 'M5 3h14v18H5z M8 8l2 2 4-4 M8 15h8',
  mastery: 'M7 3h10v7a5 5 0 0 1-10 0z M7 5H3v3q0 4 5 4 M17 5h4v3q0 4-5 4 M12 15v5 M7 21h10',
  progress: 'M3 21h18 M6 18v-6 M12 18V8 M18 18V3',
  review: 'M20 8a8 8 0 1 0 0 8 M20 3v5h-5',
  target: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10 M12 12h.01',
  profile: 'M12 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8 M4 21v-2a8 8 0 0 1 16 0v2',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14 M10 11v6 M14 11v6',
  archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4',
};
const svgIcon = (name, size = 20) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${BRAND_ICONS[name]}"/></svg>`;
// an inline icon node; `name` not in the set (an emoji) is shown as text, so callers can mix both
function icon(name, size = 20) {
  const s = el('span', { class: 'ico' });
  if (BRAND_ICONS[name]) s.innerHTML = svgIcon(name, size); else s.textContent = name;
  return s;
}

// Aura, the mascot: a small round avatar for a mood (teaching, thinking, evaluating, celebrating, challenging)
const AURA_ALT = { teaching: 'Aura, your tutor', thinking: 'Aura is thinking', evaluating: 'Aura is checking your answer',
  celebrating: 'Aura is celebrating', challenging: 'Aura has a challenge for you' };
function aura(mood = 'teaching', size = 32) {
  return el('img', { class: `aura aura-${mood}`, src: `/brand/aura/${mood}.png`, alt: AURA_ALT[mood], width: size, height: size });
}
// "Thinking…" with Aura, shown while a reply is on its way
const auraStatus = (mood, label) => el('div', { class: 'aura-status' }, aura(mood, 30), el('span', { class: 'muted' }, label));
function setAura(img, mood) { img.src = `/brand/aura/${mood}.png`; img.alt = AURA_ALT[mood]; img.className = `aura aura-${mood}`; }

const BLOCKED_TEXT = 'Your account is blocked. Ask the admin to unblock it.';

// the limit messages carry the number, the other errors are plain codes
function limitText(data) {
  if (data.error === 'create-limit') return `You can create up to ${data.limit} courses. Ask the admin for more.`;
  if (data.error !== 'course-limit') return '';
  return data.limit === 0 ? 'Taking courses is not included in your plan. Ask the admin.' : `You have reached your limit of ${data.limit} courses. Ask the admin for more.`;
}
// error codes the server sends, in plain words; anything else is already a readable sentence
const ERROR_TEXTS = {
  'not-owner': 'Only the course creator or an admin can do this.',
  'not-author': 'You need the Team author permission to do this.',
  'not-admin': 'You do not have permission to do this.',
  busy: 'The AI is still answering. Wait a moment.',
  phase: 'That is not possible at this stage of the draft.',
  invalid: 'The draft still has errors. Fix them first.',
  archived: 'This course is archived, so nobody new can start it.',
  'no-run': 'Start the course before you rate it.',
  'steps-mode': 'This lesson is played step by step, not as a free chat.',
  'chat-mode': 'This lesson is an AI chat, not a step-by-step lesson.',
  blocked: 'Your account is blocked. Ask the admin to unblock it.',
  'no-user': 'Please sign in again.',
};
const errText = (code) => (code === 'no-credits' ? noCreditsText() : ERROR_TEXTS[code] ?? code);

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json();
  if (res.status === 401 && data.error === 'no-user') { currentUser = null; throw Object.assign(new Error('no-user'), { noUser: true }); }
  if (res.status === 403 && data.error === 'blocked') { currentUser = null; throw Object.assign(new Error(BLOCKED_TEXT), { blocked: true }); }
  if (!res.ok) { if (res.status === 402) refreshCredits(); throw new Error(limitText(data) || errText(data.error) || res.statusText); }
  return data;
}

/* ---------- credits: the bar at the top of every page, the number in the thin rail, the low-credit notice ---------- */
// whole credits, "<1" for a little left; the exact 2-decimal number is in the tooltip
const fmtCredits = (n) => (n <= 0 ? '0' : n < 1 ? '<1' : Math.floor(n).toLocaleString('en'));
// rough numbers for people: under 10 as they are, else the nearest 5, 50, 500 ... (4,080 -> 4,000; 37 -> 35)
function niceRound(n) {
  if (n < 10) return Math.round(n);
  const step = 10 ** Math.floor(Math.log10(n)) / 2;
  return Math.round(n / step) * step;
}

// one plain sentence on what credits buy: tutor replies, lessons with the tutor, graded open answers.
// est = { tutorReplies, gradedAnswers } (null = unknown); a part that rounds to nothing is left out
function estimateSentence(credits, est, repliesPerLesson) {
  if (!(credits > 0) || !est || est.tutorReplies === null) return '';
  const num = (n) => n.toLocaleString('en');
  const c = `${num(credits)} ${credits === 1 ? 'credit' : 'credits'}`;
  const replies = niceRound(est.tutorReplies);
  if (replies < 1) return `${c} is less than one tutor reply.`;
  const lessons = niceRound(est.tutorReplies / repliesPerLesson), graded = est.gradedAnswers === null ? 0 : niceRound(est.gradedAnswers);
  const lessonPart = lessons >= 1 ? ` — roughly ${num(lessons)} ${lessons === 1 ? 'lesson' : 'lessons'} with the tutor` : '';
  const gradedPart = graded >= 1 ? ` or get about ${num(graded)} open ${graded === 1 ? 'answer' : 'answers'} graded` : '';
  const dash = lessonPart && gradedPart ? ' —' : '';
  return `With ${c} you can have about ${num(replies)} tutor ${replies === 1 ? 'reply' : 'replies'}${lessonPart}${dash}${gradedPart}.`;
}

const CREDIT_ALERT_KEY = 'ai-tutor.credit-alert';

// { balance, pct (0-1 of what was added last), cls, team, canRequest }; admins have their own wallet too
function creditLevel() {
  const c = currentUser?.credits;
  if (!c) return null;
  const pct = c.lastAdded > 0 ? Math.min(1, Math.max(0, c.balance / c.lastAdded)) : 0;
  return { ...c, pct, cls: c.balance <= 0 ? 'out' : pct * 100 <= c.alertPercent ? 'low' : '' };
}

const noCreditsText = () => (currentUser?.credits?.canRequest === false
  ? 'Your team is out of credits. Ask your Team admin to add credits.' : 'You are out of credits. Add credits to keep using the AI.');

// kind 'top': the sticky strip at the top of the main column, "Credits left: 420 of 500" with a bar and a link to Add credits;
// 'side': only the % in the thin sidebar rail
function creditMeter(kind) {
  const m = el(kind === 'top' ? 'div' : 'a', { class: `cred-meter ${kind}${kind === 'top' ? ' cred-top' : ''}` });
  m.dataset.kind = kind;
  setTimeout(paintCredits, 0);
  return m;
}

function paintCredits() {
  const lv = creditLevel();
  for (const m of document.querySelectorAll('.cred-meter')) {
    m.hidden = !lv;
    if (m.hidden) continue;
    const label = `${lv.team ? 'Team credits' : 'Credits'}`;
    const pct = Math.round(lv.pct * 100);
    const ask = lv.canRequest ? 'Click to add credits' : 'Ask your Team admin to add credits';
    m.className = `cred-meter ${m.dataset.kind} ${lv.cls}${m.dataset.kind === 'top' ? ' cred-top' : ''}`;
    m.title = `${label}: ${lv.balance} (${pct}% of the last top-up).${m.dataset.kind === 'top' ? '' : ` ${ask}.`}`;
    const bar = el('div', { class: 'bar cred-bar' }, el('div', { class: 'bar-fill', style: `width:${pct}%` }));
    if (m.dataset.kind === 'top') {
      m.replaceChildren(el('span', { class: 'cred-text' }, `${label} left: `, el('strong', {}, fmtCredits(lv.balance)), lv.balance <= lv.lastAdded && ` of ${fmtCredits(lv.lastAdded)}`),
        bar, lv.cls ? el('a', { class: 'cred-add', href: '#/credits' }, currentUser.admin ? 'Add credits' : 'Ask for more credits')
          : lv.canRequest ? el('a', { class: 'cred-add', href: '#/credits' }, 'Add credits') : el('span', { class: 'cred-add muted' }, 'Ask your Team admin'));
      continue;
    }
    m.href = '#/credits';
    m.replaceChildren(el('div', { class: 'cred-pct' }, `${pct}%`));
  }
  creditNotice(lv);
}

// once per top-up and level (low, then out): one dismissible banner at the top of the main column
function creditNotice(lv) {
  const old = document.getElementById('cred-banner');
  const level = !lv || !lv.cls ? '' : lv.cls;
  const mark = `${lv?.topUpAt ?? 'start'}:${level}`;
  let seen = null;
  try { seen = localStorage.getItem(CREDIT_ALERT_KEY); } catch { /* no storage */ }
  if (!level || (seen ?? '').split(',').includes(mark)) { old?.remove(); return; }
  const col = document.querySelector('.main-col');
  if (old || !col) return;
  const close = () => { try { localStorage.setItem(CREDIT_ALERT_KEY, `${seen ? seen + ',' : ''}${mark}`.split(',').slice(-6).join(',')); } catch { /* no storage */ } document.getElementById('cred-banner')?.remove(); };
  col.prepend(el('div', { id: 'cred-banner', class: `cred-banner ${level}` },
    el('span', {}, level === 'out' ? noCreditsText() : `Only ${Math.round(lv.pct * 100)}% of your credits are left (${fmtCredits(lv.balance)}).${lv.canRequest ? '' : ' Ask your Team admin to add credits.'}`),
    el('a', { class: 'cred-banner-link', href: '#/credits', onclick: close }, currentUser.admin ? 'Add credits' : 'Ask for more credits'),
    el('button', { onclick: close, ariaLabel: 'Dismiss' }, '✕')));
}

// reload the numbers (after a tutor reply or a build turn)
async function refreshCredits() {
  if (!currentUser) return;
  try { currentUser.credits = await api('/credits'); paintCredits(); } catch { /* the meter keeps its last numbers */ }
}

function timeAgo(iso) {
  const sec = (new Date(iso) - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(sec) >= size) return rtf.format(Math.round(sec / size), unit);
  }
  return 'just now';
}

// "Week 6: Storage" -> "Week 6 — Storage"
function positionText(e) {
  if (!e.positionTitle) return 'Completed';
  const title = e.positionTitle.replace(': ', ' — ');
  return e.moduleNumber ? `Module ${e.moduleNumber} · ${title}` : title;
}

// "★ 4.5 (3)", empty until somebody rated
const ratingText = (r) => (r && r.count ? `★ ${r.avg} (${r.count})` : '');

// five stars showing the learner's own rating; onPick(n) saves it
function starPicker(mine, onPick) {
  const row = el('span', { class: 'stars', role: 'group', ariaLabel: 'Rate this course' });
  for (let n = 1; n <= 5; n++) {
    row.append(el('button', { class: `star${n <= (mine ?? 0) ? ' on' : ''}`, title: `${n} star${n === 1 ? '' : 's'}`, ariaLabel: `${n} star${n === 1 ? '' : 's'}`, onclick: () => onPick(n) }, '★'));
  }
  return row;
}

// "≈ 180 credits" chip of a course; nothing until the course has an estimate
const estimateChip = (c) => c.estimatedCredits ? chip(`≈ ${fmtCredits(c.estimatedCredits)} credits`, 'plain') : '';

// the start page line: what the course needs and what the learner has; `short` = the balance does not cover it
function startCreditsNote(estimate, balance) {
  if (!estimate) return null;
  const text = `This course needs about ${fmtCredits(estimate)} credits. You have ${fmtCredits(balance)}.`;
  return estimate > balance ? { text, short: true, warning: 'You may run out of credits before the end. You can still start.' } : { text, short: false, warning: '' };
}

function chip(text, cls = '') { return el('span', { class: `chip ${cls}` }, text); }

/* ---------- course languages (the list mirrors src/languages.ts) ---------- */
const COURSE_LANGUAGES = [['en', 'English'], ['ru', 'Русский'], ['he', 'עברית']];
const languageName = (code) => COURSE_LANGUAGES.find(([c]) => c === code)?.[1] ?? code;

// "EN" on a course card; shown only when the course is not in the viewer's language or the catalog mixes languages (`all`)
function languageChip(courseLanguage, all = false) {
  const c = chip(courseLanguage.toUpperCase(), 'lang');
  c.title = languageName(courseLanguage);
  c.hidden = !all && courseLanguage === currentUser?.courseLanguage;
  return c;
}

// "Also in: Русский · עברית": links to the other courses of a translation group (nothing when there are none)
function alsoIn(translations) {
  if (!translations?.length) return '';
  const links = translations.flatMap((t, i) => [i ? ' · ' : '', el('a', { href: `#/course/${t.id}`, title: t.title }, languageName(t.language))]);
  return el('p', { class: 'also-in muted' }, 'Also in: ', ...links);
}

// a small select of the three languages (plus "All languages"); onPick gets the code or 'all'
function languagePicker(value, onPick) {
  const s = el('select', { class: 'lang-select', title: 'Course language', onchange: () => onPick(s.value) },
    el('option', { value: 'all' }, 'All languages'), ...COURSE_LANGUAGES.map(([code, name]) => el('option', { value: code }, name)));
  s.setAttribute('aria-label', 'Course language');
  s.value = value;
  return s;
}

// Hebrew runs right to left: every text block picks its own direction, so mixed English lines stay correct; code stays left to right
function autoDir(node) {
  node.dir = 'auto';
  for (const b of node.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th')) b.dir = 'auto';
  for (const p of node.querySelectorAll('pre')) p.dir = 'ltr';
  return node;
}

function progressBar(passed, total) {
  const pct = total ? Math.round((passed / total) * 100) : 0;
  const bar = el('div', { class: 'bar' }, el('div', { class: 'bar-fill' }));
  bar.firstChild.style.width = pct + '%';
  return el('div', { class: 'progress' },
    el('div', { class: 'progress-top' }, el('span', {}, `${passed} of ${total} assessments passed`), el('strong', {}, pct + '%')), bar);
}

function cover(c) {
  const d = el('div', { class: 'cover' }, el('span', { class: 'cover-icon' }, c.icon));
  d.style.setProperty('--course', c.color);
  return d;
}

/* ---------- modal ---------- */
function openModal(content) {
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (ev) => { if (ev.key === 'Escape') close(); };
  const overlay = el('div', { class: 'overlay', onclick: (ev) => { if (ev.target === overlay) close(); } },
    el('div', { class: 'modal', role: 'dialog' }, content));
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  const first = overlay.querySelector('input, button.primary, button');
  if (first) first.focus();
  return close;
}

function confirmModal({ title, text, action, danger }) {
  return new Promise((resolve) => {
    const done = (v) => { close(); resolve(v); };
    const close = openModal(el('div', {},
      el('h2', {}, title), el('p', { class: 'muted' }, text),
      el('div', { class: 'modal-actions' },
        el('button', { onclick: () => done(false) }, 'Cancel'),
        el('button', { class: danger ? 'danger' : 'primary', onclick: () => done(true) }, action))));
  });
}

/* ---------- "⋯" menu ---------- */
function menu(items) {
  const list = el('div', { class: 'menu-list', hidden: true });
  const btn = el('button', { class: 'icon-btn', title: 'More actions', ariaLabel: 'More actions' }, '⋯');
  const closeAll = () => { list.hidden = true; document.removeEventListener('click', closeAll); removeEventListener('scroll', closeAll, true); };
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const wasOpen = !list.hidden;
    document.dispatchEvent(new Event('click'));
    if (!wasOpen) { list.hidden = false; place(); document.addEventListener('click', closeAll); addEventListener('scroll', closeAll, true); }
  });
  // fixed to the window, so a scrolling table or card never clips it; opens upward when there is no room below
  const place = () => {
    const r = btn.getBoundingClientRect();
    const h = list.offsetHeight, w = list.offsetWidth;
    list.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    list.style.top = (r.bottom + 6 + h <= innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - h)) + 'px';
  };
  for (const [label, fn] of items) list.append(el('button', { class: 'menu-item', onclick: fn }, label));
  return el('div', { class: 'menu' }, btn, list);
}

/* ---------- sidebar: one layout for every screen ---------- */
// Desktop: the toggle collapses the sidebar to a thin icon rail (remembered). Under 760px the rail is always
// there and the toggle opens the full sidebar as a drawer. `sb-rail` on <html> means "the rail is showing".
// light / dark / system, picked on the user page; this browser only
const THEME_KEY = 'ai-tutor.theme';
function applyTheme(t) { if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
try { applyTheme(localStorage.getItem(THEME_KEY)); } catch { /* no storage: follow the system */ }

const SIDEBAR_KEY = 'ai-tutor.sidebar';
const root = document.documentElement;
const narrow = matchMedia('(max-width: 760px)');
try { if (localStorage.getItem(SIDEBAR_KEY) === 'collapsed') root.classList.add('sb-collapsed'); } catch { /* no storage: start open */ }

const toggleLabel = () => root.classList.contains('sb-rail') ? 'Expand the sidebar' : 'Collapse the sidebar';
function syncRail() {
  root.classList.toggle('sb-rail', narrow.matches ? !root.classList.contains('sb-open') : root.classList.contains('sb-collapsed'));
  for (const b of document.querySelectorAll('.sb-toggle')) b.title = b.ariaLabel = toggleLabel();
}
syncRail();
narrow.addEventListener('change', () => { root.classList.remove('sb-open'); syncRail(); });

function toggleSidebar() {
  if (narrow.matches) root.classList.toggle('sb-open');
  else {
    const collapsed = root.classList.toggle('sb-collapsed');
    try { localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'open'); } catch { /* state just won't persist */ }
  }
  syncRail();
}

function sidebarToggle() {
  const btn = el('button', { class: 'sb-toggle', title: toggleLabel(), ariaLabel: toggleLabel(), onclick: toggleSidebar });
  btn.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="15" height="13" rx="2.5"/><path d="M7.5 3.5v13"/></svg>';
  return btn;
}

// top of the sidebar: the wordmark or the back link on the left, the toggle on the right (first in the rail)
function sidebarHead(lead) { return el('div', { class: 'sb-head' }, lead, sidebarToggle()); }

// sidebar: node for the left column; main: node for the rest
function layout(sidebar, main) {
  root.classList.remove('sb-open');
  const close = () => { root.classList.remove('sb-open'); syncRail(); };
  syncRail();
  return el('div', { class: 'app' },
    el('aside', { class: 'sidebar', onclick: (ev) => { if (ev.target.closest('a')) close(); } }, sidebar),
    el('div', { class: 'backdrop', onclick: close }),
    el('div', { class: 'main-col' }, creditMeter('top'), main));
}

// The tutor may end a message with "[[choices: A | B | C]]". Returns the text without it (also while it is
// only partly streamed: everything from "[[" on is hidden) and the parsed options (max 4, empty until complete).
function splitChoices(raw) {
  const at = raw.search(/\[\[|\[$/);
  if (at === -1) return { text: raw, choices: [] };
  const m = raw.slice(at).match(/^\[\[\s*choices\s*:([^\]]*)\]\]\s*$/i);
  const choices = m ? m[1].split('|').map((c) => c.trim()).filter(Boolean).slice(0, 4) : [];
  return { text: raw.slice(0, at).trimEnd(), choices };
}

// Counts time on screen: while the page is visible and focused, a heartbeat goes out every 30 s.
// target() gives { itemId, stepId } or null; returns stop(), which sends the final beat.
function trackActive(eid, target) {
  const url = `/api/enrollments/${eid}/active`;
  let timer = null, first = true;
  const beat = (final) => {
    const t = target();
    if (!t) return;
    const body = JSON.stringify({ ...t, first });
    first = false;
    if (final) navigator.sendBeacon(url, body);
    else fetch(url, { method: 'POST', body }).catch(() => {});
  };
  const watching = () => document.visibilityState === 'visible' && document.hasFocus();
  const sync = () => {
    if (watching() && !timer) { first = true; beat(false); timer = setInterval(() => beat(false), 30000); }
    else if (!watching() && timer) { clearInterval(timer); timer = null; beat(true); }
  };
  document.addEventListener('visibilitychange', sync);
  addEventListener('focus', sync);
  addEventListener('blur', sync);
  sync();
  return () => {
    document.removeEventListener('visibilitychange', sync);
    removeEventListener('focus', sync);
    removeEventListener('blur', sync);
    if (timer) { clearInterval(timer); timer = null; beat(true); }
  };
}

/* ---------- study time: totals and the list of study periods (learner screen and Team member page) ---------- */
const STUDY_KINDS = ['learning', 'checks', 'exercise', 'assessment', 'chat'];

function studyDur(sec) {
  const m = Math.round(sec / 60);
  if (sec <= 0) return '0 min';
  if (m < 1) return '<1 min';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

// seconds studied today and this week (Monday on), by each period's start in the viewer's local time
function studyTotals(periods) {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const week = new Date(day); week.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  const sum = (from) => periods.filter((p) => new Date(p.start) >= from).reduce((a, p) => a + p.seconds, 0);
  return { today: sum(day), week: sum(week) };
}

const studyDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const studyClock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
// kinds with at least a minute, e.g. "25 learning · 9 checks"
const studyKinds = (kinds) => STUDY_KINDS.filter((k) => Math.round((kinds[k] ?? 0) / 60) >= 1)
  .map((k) => `${Math.round(kinds[k] / 60)} ${k}`).join(' · ');

// the stat tiles: today / this week / all time (`all` also holds the time from before periods were kept)
function studyTotalsRow(periods, all) {
  const t = studyTotals(periods);
  const tile = (label, sec) => el('div', { class: 'st-total' }, el('span', { class: 'st-num' }, studyDur(sec)), el('span', { class: 'st-label' }, label));
  return el('div', { class: 'st-totals' }, tile('Today', t.today), tile('This week', t.week), tile('All time', all ?? periods.reduce((a, p) => a + p.seconds, 0)));
}

// one line per period, newest first; periods carry icon/title on the Team page
function studyList(periods, limit = 60) {
  if (!periods.length) return el('p', { class: 'muted st-empty' }, 'No study time recorded yet. It is counted from now on.');
  const rows = periods.slice(0, limit).map((p) => el('li', { class: 'st-row' },
    p.icon && el('span', { class: 'st-icon', title: p.title }, p.icon),
    el('span', { class: 'st-when' }, `${studyDay(p.start)} · ${studyClock(p.start)}–${studyClock(p.end)}`),
    el('strong', { class: 'st-dur' }, studyDur(p.seconds)),
    el('span', { class: 'st-kinds muted' }, studyKinds(p.kinds))));
  return el('ul', { class: 'st-list' }, ...rows,
    periods.length > limit && el('li', { class: 'muted st-more' }, `${periods.length - limit} older periods not shown`));
}

/* ---------- course approval (Admin tab, My Team section and the course page share these) ---------- */
// "Waiting for approval" or "Not approved: <reason>"
const approvalText = (a) => (a.status === 'pending' ? 'Waiting for approval' : `Not approved${a.reason ? `: ${a.reason}` : ''}`);

async function approveCourse(courseId, done) {
  try { await api(`/courses/${courseId}/approve`, 'POST'); done(); } catch (x) { notice('That did not work', x.message); }
}

// the reason is optional; the course stays hidden and its author sees the reason
function rejectModal(title, courseId, done) {
  const reason = el('textarea', { rows: 3, maxLength: 500, placeholder: 'Reason (optional)' });
  const err = el('div', { class: 'error' });
  const close = openModal(el('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    try { await api(`/courses/${courseId}/reject`, 'POST', { reason: reason.value.trim() }); close(); done(); } catch (x) { err.textContent = x.message; }
  } },
    el('h2', {}, 'Reject this course?'), el('p', { class: 'muted' }, `"${title}" stays hidden. Its author sees your reason and can publish an improved version.`),
    el('label', {}, 'Reason', reason), err,
    el('div', { class: 'modal-actions' }, el('button', { type: 'button', onclick: () => close() }, 'Cancel'), el('button', { class: 'danger', type: 'submit' }, 'Reject'))));
  reason.focus();
}

// the pending courses: title, author, team or Public, date, then Open / Approve / Reject
function approvalsTable(list, done) {
  const row = (r) => el('tr', {},
    adminCell('Course', el('strong', {}, `${r.icon} ${r.title}`)), adminCell('Author', r.author || '—'), adminCell('Team', r.team ? r.team.name : 'Public'),
    adminCell('Submitted', new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })),
    adminCell('', el('div', { class: 'req-actions' }, el('button', { onclick: () => { location.hash = `#/course/${r.courseId}`; } }, 'Open'),
      el('button', { class: 'primary', onclick: () => approveCourse(r.courseId, done) }, 'Approve'),
      el('button', { class: 'danger-text', onclick: () => rejectModal(r.title, r.courseId, done) }, 'Reject'))));
  return adminTable(['Course', 'Author', 'Team', 'Submitted', ''], list.map(row));
}

// plan prices: 1 credit = 1 cent, minus the plan's discount; "$18 (10% off)"
const usd = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
function planPriceText(p) {
  const d = p.discountPercent || 0;
  return usd(Math.round(p.credits / 100 * (1 - d / 100) * 100) / 100) + (d ? ` (${d}% off)` : '');
}

// the bar between the task and the answer: drag it (or use the arrow keys) to share the width; the share is remembered
const SPLIT_KEY = 'ai-tutor.editor-split';
function splitter(left) {
  const clamp = (v) => Math.min(75, Math.max(20, v));
  const set = (v) => {
    v = clamp(v);
    left.style.flexBasis = v + '%';
    bar.setAttribute('aria-valuenow', String(Math.round(v)));
    try { localStorage.setItem(SPLIT_KEY, String(v)); } catch { /* no storage */ }
  };
  const bar = el('div', { class: 'editor-split', role: 'separator', tabIndex: 0, ariaOrientation: 'vertical', ariaLabel: 'Resize the task and the answer', title: 'Drag to resize' });
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    const box = bar.parentElement.getBoundingClientRect();
    const move = (ev) => set((ev.clientX - box.left) / box.width * 100);
    const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.classList.remove('dragging'); };
    bar.classList.add('dragging');
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
  });
  bar.addEventListener('keydown', (e) => {
    const now = parseFloat(left.style.flexBasis) || 42;
    if (e.key === 'ArrowLeft') { e.preventDefault(); set(now - 5); }
    if (e.key === 'ArrowRight') { e.preventDefault(); set(now + 5); }
  });
  let saved = null;
  try { saved = parseFloat(localStorage.getItem(SPLIT_KEY)); } catch { /* no storage */ }
  if (saved) left.style.flexBasis = clamp(saved) + '%';
  return bar;
}
