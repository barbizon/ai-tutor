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

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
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

function chip(text, cls = '') { return el('span', { class: `chip ${cls}` }, text); }

function progressBar(passed, total) {
  const pct = total ? Math.round((passed / total) * 100) : 0;
  const bar = el('div', { class: 'bar' }, el('div', { class: 'bar-fill' }));
  bar.firstChild.style.width = pct + '%';
  return el('div', { class: 'progress' },
    el('div', { class: 'progress-top' }, el('span', {}, `${passed} of ${total} gates passed`), el('strong', {}, pct + '%')), bar);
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
  const btn = el('button', { class: 'icon-btn', title: 'More', ariaLabel: 'More actions' }, '⋯');
  const closeAll = () => { list.hidden = true; document.removeEventListener('click', closeAll); };
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const wasOpen = !list.hidden;
    document.dispatchEvent(new Event('click'));
    if (!wasOpen) { list.hidden = false; document.addEventListener('click', closeAll); }
  });
  for (const [label, fn] of items) list.append(el('button', { class: 'menu-item', onclick: fn }, label));
  return el('div', { class: 'menu' }, btn, list);
}

/* ---------- sidebar: one layout for every screen ---------- */
const SIDEBAR_KEY = 'ai-tutor.sidebar';
const root = document.documentElement;
try { if (localStorage.getItem(SIDEBAR_KEY) === 'collapsed') root.classList.add('sb-collapsed'); } catch { /* no storage: start open */ }

function toggleSidebar() {
  if (matchMedia('(max-width: 760px)').matches) { root.classList.toggle('sb-open'); return; }
  const collapsed = root.classList.toggle('sb-collapsed');
  try { localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'open'); } catch { /* state just won't persist */ }
}

function sidebarToggle() {
  const btn = el('button', { class: 'sb-toggle', title: 'Show or hide the sidebar', ariaLabel: 'Show or hide the sidebar', onclick: toggleSidebar });
  btn.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="15" height="13" rx="2.5"/><path d="M7.5 3.5v13"/></svg>';
  return btn;
}

// sidebar: node for the left column; main: node for the rest
function layout(sidebar, main) {
  root.classList.remove('sb-open');
  const close = () => root.classList.remove('sb-open');
  return el('div', { class: 'app' },
    el('aside', { class: 'sidebar', onclick: (ev) => { if (ev.target.closest('a')) close(); } }, sidebar),
    el('div', { class: 'backdrop', onclick: close }),
    el('div', { class: 'main-col' }, main));
}
