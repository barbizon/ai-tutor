/* ---------- screens: my courses, all courses, recycle bin ---------- */
const inBin = (c) => c.enrollment && c.enrollment.binnedAt;
const onList = (c) => c.enrollment && !c.enrollment.binnedAt;

function shell(active, courses, content) {
  const counts = { my: courses.filter(onList).length, all: courses.length, bin: courses.filter(inBin).length };
  const link = (key, icon, label) => el('a', { class: 'nav-link' + (key === active ? ' active' : ''), href: `#/${key}` },
    el('span', { class: 'nav-icon' }, icon), el('span', { class: 'nav-label' }, label), el('span', { class: 'badge' }, String(counts[key])));
  return layout(
    el('nav', {},
      el('div', { class: 'wordmark' }, el('span', { class: 'logo' }, 'A'), 'AI Tutor'),
      el('div', { class: 'nav' }, link('my', '🎓', 'My courses'), link('all', '📚', 'All courses'), link('bin', '🗑️', 'Recycle bin'))),
    el('main', { class: 'content' }, ...content));
}

function header(title, subtitle) {
  return el('header', { class: 'page-head' }, el('div', { class: 'head-row' }, sidebarToggle(), el('h1', {}, title)), el('p', { class: 'muted' }, subtitle));
}

function empty(icon, title, text, button) {
  return el('div', { class: 'empty' }, el('div', { class: 'empty-icon' }, icon), el('h2', {}, title), el('p', { class: 'muted' }, text), button || '');
}

function card(c, { badge, body, actions }) {
  const node = el('article', { class: 'card' }, cover(c), el('div', { class: 'card-body' }, el('h2', {}, c.title), ...body), el('div', { class: 'card-actions' }, ...actions));
  if (badge) node.firstChild.append(badge);
  return node;
}

const goConsole = (c) => () => { location.hash = `#/course/${c.id}`; };
const continueBtn = (c) => el('button', { class: 'primary', onclick: goConsole(c) }, 'Continue');
const restoreBtn = (c, reload) => el('button', { class: 'primary', onclick: async () => { await api(`/courses/${c.id}/restore`, 'POST'); reload(); } }, 'Restore');

function progressBlock(c) {
  const e = c.enrollment;
  return [el('p', { class: 'position' }, positionText(e)), progressBar(e.passedGates, e.gatedCount)];
}

function statTile(label, value, sub) {
  return el('div', { class: 'stat' }, el('span', { class: 'stat-label' }, label), el('strong', {}, value), sub && el('span', { class: 'muted stat-sub' }, sub));
}

function ring(pct, color) {
  const r = el('div', { class: 'ring', title: `${pct}% passed` }, el('span', {}, pct + '%'));
  r.style.setProperty('--pct', pct + '%');
  r.style.setProperty('--course', color);
  return r;
}

function scoreBar(latest, passMark) {
  if (!latest) return el('span', { class: 'muted' }, '—');
  const fill = el('div', { class: 'score-fill ' + (latest.passed ? 'ok' : 'low') });
  fill.style.width = latest.total + '%';
  const mark = el('div', { class: 'score-mark', title: `Pass mark ${passMark}` });
  mark.style.left = passMark + '%';
  return el('div', { class: 'score' }, el('div', { class: 'score-track' }, fill, mark), el('strong', {}, String(latest.total)));
}

function rubricChips(latest) {
  if (!latest) return '';
  return el('div', { class: 'rchips' }, ...latest.items.map((i) =>
    el('span', { class: 'rchip' + (i.earned / i.max < 0.75 ? ' low' : '') }, `${i.name} ${i.earned}/${i.max}`)));
}

const STATUS_LABEL = { passed: 'Passed', retest: 'Retest', 'in-progress': 'In progress', 'not-started': 'Not started' };

function gradesTable(c) {
  const head = el('div', { class: 'grow ghead' }, ...['Item', 'Attempts', 'Latest score', 'Breakdown', 'Best', 'Status'].map((t) => el('span', {}, t)));
  const rows = c.grades.map((g) => {
    const row = el('div', { class: 'grow' },
      el('span', { class: 'g-title' }, g.title.replace(': ', ' — ')),
      el('span', { class: 'g-att' }, String(g.attempts)),
      el('span', { class: 'g-score' }, scoreBar(g.latest, c.passMark)),
      el('span', { class: 'g-break' }, rubricChips(g.latest)),
      el('span', { class: 'g-best' }, g.best === null ? '—' : String(g.best)),
      el('span', { class: 'g-status' }, el('span', { class: 'status ' + g.status }, STATUS_LABEL[g.status])));
    return row;
  });
  return el('div', { class: 'grades' }, head, ...rows,
    c.notStartedCount ? el('p', { class: 'muted not-started' }, `+ ${c.notStartedCount} not started`) : '');
}

function dashCard(c, full, reload) {
  const course = full.find((x) => x.id === c.id);
  const stage = c.stage && stageStepper({ stage: c.stage, enrollment: { passMark: c.passMark } });
  const where = el('section', { class: 'where' },
    el('h3', {}, 'Where you stopped'),
    el('p', { class: 'where-at' }, el('strong', {}, c.position.title ? c.position.title.replace(': ', ' — ') : 'Completed'),
      c.position.moduleTitle && el('span', { class: 'muted' }, ` · ${c.position.moduleTitle}`)),
    stage || '',
    c.stoppedAt && el('blockquote', { class: 'quote' }, c.stoppedAt));
  const head = el('header', { class: 'dash-head' },
    el('span', { class: 'dash-icon' }, c.icon),
    el('div', { class: 'dash-title' }, el('h2', {}, c.title),
      el('div', { class: 'chips' }, chip(`Pass mark ${c.passMark}`), chip(`${c.passed} of ${c.gated} gates`), chip(`Active ${timeAgo(c.lastActivityAt)}`))),
    ring(c.percent, c.color),
    el('div', { class: 'dash-actions' }, continueBtn(c), menu([
      ['Settings', () => showSetup(course)],
      ['Move to recycle bin', async () => { await api(`/courses/${c.id}/bin`, 'POST'); reload(); }],
    ])));
  const node = el('article', { class: 'dash-card' }, head, where,
    el('section', {}, el('h3', {}, 'Grades'), gradesTable(c)));
  node.style.setProperty('--course', c.color);
  return node;
}

async function showMy(courses, reload) {
  const dash = await api('/dashboard');
  const s = dash.summary;
  const strip = el('div', { class: 'stats' },
    statTile('Courses in progress', String(s.coursesInProgress)),
    statTile('Gates passed', `${s.gatesPassed} / ${s.gatesTotal}`),
    statTile('Average score', s.averageScore === null ? '—' : String(s.averageScore), 'latest assessments'),
    statTile('Last active', s.lastActivityAt ? timeAgo(s.lastActivityAt) : '—'));
  const list = el('div', { class: 'dash-list' }, ...dash.courses.map((c) => dashCard(c, courses, reload)));
  return [header('My courses', 'Pick up where you left off.'),
    dash.courses.length ? el('div', {}, strip, list) : empty('🌱', 'Nothing on your list yet', 'Browse the catalog and start your first course.',
      el('button', { class: 'primary', onclick: () => { location.hash = '#/all'; } }, 'Browse all courses'))];
}

async function showAll(courses, reload) {
  const grid = el('div', { class: 'grid' });
  for (const c of courses) {
    let badge = null, button = el('button', { class: 'primary', onclick: () => showSetup(c) }, 'Start');
    if (inBin(c)) { badge = el('span', { class: 'ribbon bin' }, 'In recycle bin'); button = restoreBtn(c, reload); }
    else if (onList(c)) { badge = el('span', { class: 'ribbon' }, '✓ On my list'); button = continueBtn(c); }
    grid.append(card(c, {
      badge,
      body: [el('p', { class: 'desc' }, c.description),
        el('div', { class: 'chips' }, chip(c.style === 'deep' ? 'Deep' : 'Practical'), chip(`${c.itemCount} lessons`), chip(`Pass mark ${c.defaultPassMark}`))],
      actions: [button],
    }));
  }
  return [header('All courses', 'Everything you can learn here.'),
    courses.length ? grid : empty('📭', 'No courses yet', 'Add one under courses/ and it will show up here.')];
}

async function showBin(courses, reload) {
  const binned = courses.filter(inBin);
  const grid = el('div', { class: 'grid' });
  for (const c of binned) {
    grid.append(card(c, {
      body: [...progressBlock(c), el('div', { class: 'chips' }, chip(`Binned ${timeAgo(c.enrollment.binnedAt)}`))],
      actions: [restoreBtn(c, reload), el('button', { class: 'danger-text', onclick: async () => {
        const ok = await confirmModal({ title: 'Delete forever?', action: 'Delete forever', danger: true,
          text: `"${c.title}" and all of its progress, scores and messages will be permanently removed. This cannot be undone.` });
        if (ok) { await api(`/courses/${c.id}/enrollment`, 'DELETE'); reload(); }
      } }, 'Delete forever')],
    }));
  }
  return [header('Recycle bin', 'Binned courses keep all their progress until you delete them.'),
    binned.length ? grid : empty('🍃', 'The bin is empty', 'Courses you move here keep their progress and can be restored any time.')];
}

const SCREENS = { my: showMy, all: showAll, bin: showBin };

async function showCatalog(screen) {
  const courses = await api('/courses');
  const content = await SCREENS[screen](courses, () => showCatalog(screen));
  app.replaceChildren(shell(screen, courses, content));
}

/* setup panel (Start and Settings), shown in a modal */
// onSave: console settings. Saves with PATCH, closes the modal and calls back instead of (re)enrolling.
function showSetup(course, onSave) {
  const e = course.enrollment;
  const passMark = el('input', { type: 'number', min: 1, max: 100, value: e ? e.passMark : course.defaultPassMark });
  const engine = el('select', {}, el('option', { value: 'claude' }, 'claude'), el('option', { value: 'codex' }, 'codex'));
  engine.value = e ? e.engine : 'claude';
  const model = el('input', { type: 'text', value: e ? e.model : 'sonnet' });
  engine.addEventListener('change', () => { if (!e) model.value = engine.value === 'claude' ? 'sonnet' : ''; });
  const err = el('div', { class: 'error' });
  const go = el('button', { class: 'primary', onclick: async () => {
    try {
      const body = { passMark: Number(passMark.value), engine: engine.value, model: model.value };
      if (onSave) { await api(`/courses/${course.id}/settings`, 'PATCH', body); close(); await onSave(); return; }
      await api(`/courses/${course.id}/enroll`, 'POST', body);
      location.hash = `#/course/${course.id}`;
    } catch (x) { err.textContent = x.message; }
  } }, e ? 'Save and continue' : 'Start');
  const close = openModal(el('div', { class: 'setup' },
    el('h2', {}, `${course.icon} ${course.title}`),
    el('label', {}, 'Pass mark (1-100)', passMark),
    el('label', {}, 'Engine', engine),
    el('label', {}, 'Model', model),
    err, el('div', { class: 'modal-actions' }, go)));
}
