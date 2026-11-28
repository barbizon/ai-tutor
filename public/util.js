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

const NO_TOKENS_TEXT = 'You\u2019ve used this month\u2019s AI allowance. Ask the admin for more.';
// the limit messages carry the number, the other errors are plain codes
function limitText(data) {
  if (data.error === 'create-limit') return `You can create up to ${data.limit} courses. Ask the admin for more.`;
  if (data.error !== 'course-limit') return '';
  return data.limit === 0 ? 'Taking courses is not included in your plan. Ask the admin.' : `You have reached your limit of ${data.limit} courses. Ask the admin for more.`;
}
// error codes the server sends, in plain words; anything else is already a readable sentence
const ERROR_TEXTS = {
  'no-tokens': NO_TOKENS_TEXT,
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
const errText = (code) => ERROR_TEXTS[code] ?? code;

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json();
  if (res.status === 401 && data.error === 'no-user') { currentUser = null; throw Object.assign(new Error('no-user'), { noUser: true }); }
  if (res.status === 403 && data.error === 'blocked') { currentUser = null; throw Object.assign(new Error(BLOCKED_TEXT), { blocked: true }); }
  if (!res.ok) { if (res.status === 402) refreshTokens(); throw new Error(limitText(data) || errText(data.error) || res.statusText); }
  return data;
}

/* ---------- monthly token allowance: 950 / 12k / 1.4M, the sidebar meter, the run chip, the 30% notice ---------- */
const fmtTokens = (n) => (n < 1000 ? String(n) : n < 1e6 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`);
const TOKEN_ALERT_KEY = 'ai-tutor.token-alert';

// { left, allowance, pct (0-1), cls } or null for unlimited users
function tokenLevel() {
  const t = currentUser?.tokens;
  if (!t) return null;
  if (t.allowance === null) return { unlimited: true, used: t.used };
  const left = Math.max(0, t.allowance - t.used);
  const pct = t.allowance ? left / t.allowance : 0;
  return { left, allowance: t.allowance, pct, cls: left === 0 ? 'out' : pct <= 0.3 ? 'low' : '' };
}

// kind 'side': "Tokens: 1.4M of 2M left" with a bar (a percent in the thin rail); 'chip': "1.4M left"
function tokenMeter(kind) {
  const m = el('div', { class: `tok-meter ${kind}` });
  m.dataset.kind = kind;
  setTimeout(paintTokens, 0);
  return m;
}

function paintTokens() {
  const lv = tokenLevel();
  for (const m of document.querySelectorAll('.tok-meter')) {
    m.hidden = !lv || (lv.unlimited && m.dataset.kind === 'chip');
    if (m.hidden) continue;
    if (lv.unlimited) {        // no allowance (admins): just what was used this month
      m.className = `tok-meter ${m.dataset.kind}`;
      m.title = `AI used this month: ${fmtTokens(lv.used)} tokens (no limit)`;
      m.replaceChildren(el('div', { class: 'tok-text' }, `AI used this month: ${fmtTokens(lv.used)}`), el('div', { class: 'tok-pct' }, fmtTokens(lv.used)));
      continue;
    }
    m.className = `tok-meter ${m.dataset.kind} ${lv.cls}`;
    const pct = Math.round(lv.pct * 100);
    if (m.dataset.kind === 'chip') { m.className += ' tool-chip static'; m.textContent = `${fmtTokens(lv.left)} left`; m.title = `Monthly AI allowance (tokens): ${fmtTokens(lv.left)} of ${fmtTokens(lv.allowance)} left`; continue; }
    m.title = `Monthly AI allowance (tokens): ${pct}% left`;
    m.replaceChildren(el('div', { class: 'tok-text' }, `AI allowance: ${fmtTokens(lv.left)} of ${fmtTokens(lv.allowance)} left`),
      el('div', { class: 'bar tok-bar' }, el('div', { class: 'bar-fill', style: `width:${pct}%` })), el('div', { class: 'tok-pct' }, `${pct}%`));
  }
  tokenNotice(lv);
}

// the first time in a month the user is at 30% or less: one dismissible banner at the top of the main column
function tokenNotice(lv) {
  const month = new Date().toISOString().slice(0, 7);
  let seen = null;
  try { seen = localStorage.getItem(TOKEN_ALERT_KEY); } catch { /* no storage */ }
  const old = document.getElementById('tok-banner');
  if (!lv || lv.unlimited || lv.pct > 0.3 || seen === month) { old?.remove(); return; }
  const col = document.querySelector('.main-col');
  if (old || !col) return;
  const close = () => { try { localStorage.setItem(TOKEN_ALERT_KEY, month); } catch { /* no storage */ } document.getElementById('tok-banner')?.remove(); };
  col.prepend(el('div', { id: 'tok-banner', class: 'tok-banner' },
    el('span', {}, lv.left === 0 ? NO_TOKENS_TEXT : `Only ${Math.round(lv.pct * 100)}% of your monthly AI allowance left (${fmtTokens(lv.left)} of ${fmtTokens(lv.allowance)} tokens).`),
    el('button', { onclick: close, ariaLabel: 'Dismiss' }, '\u2715')));
}

// reload the numbers (after a tutor reply or a build turn)
async function refreshTokens() {
  if (!currentUser) return;
  try { currentUser.tokens = await api('/tokens'); paintTokens(); } catch { /* the meter keeps its last numbers */ }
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

function chip(text, cls = '') { return el('span', { class: `chip ${cls}` }, text); }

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
    el('div', { class: 'main-col' }, main));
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
