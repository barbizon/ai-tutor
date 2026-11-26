/* ---------- screens: my courses, all courses, recycle bin ---------- */
const inBin = (c) => c.enrollment && c.enrollment.binnedAt;
const onList = (c) => c.enrollment && !c.enrollment.binnedAt;

function shell(active, courses, content) {
  const counts = { my: courses.filter(onList).length, all: courses.length, bin: courses.filter(inBin).length };
  const link = (key, icon, label) => el('a', { class: 'nav-link' + (key === active ? ' active' : ''), href: `#/${key}` },
    el('span', { class: 'nav-icon' }, icon), el('span', { class: 'nav-label' }, label), el('span', { class: 'badge' }, String(counts[key])));
  return el('div', { class: 'shell' },
    el('nav', { class: 'rail' },
      el('div', { class: 'wordmark' }, el('span', { class: 'logo' }, 'A'), 'AI Tutor'),
      el('div', { class: 'nav' }, link('my', '🎓', 'My courses'), link('all', '📚', 'All courses'), link('bin', '🗑️', 'Recycle bin'))),
    el('main', { class: 'content' }, ...content));
}

function header(title, subtitle) {
  return el('header', { class: 'page-head' }, el('h1', {}, title), el('p', { class: 'muted' }, subtitle));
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

async function showMy(courses, reload) {
  const mine = courses.filter(onList);
  const grid = el('div', { class: 'grid' });
  for (const c of mine) {
    const e = c.enrollment;
    grid.append(card(c, {
      body: [...progressBlock(c), el('div', { class: 'chips' }, chip(`Pass mark ${e.passMark}`), chip(`Active ${timeAgo(e.lastActivityAt)}`))],
      actions: [continueBtn(c), menu([
        ['Settings', () => showSetup(c)],
        ['Move to recycle bin', async () => { await api(`/courses/${c.id}/bin`, 'POST'); reload(); }],
      ])],
    }));
  }
  return [header('My courses', 'Pick up where you left off.'),
    mine.length ? grid : empty('🌱', 'Nothing on your list yet', 'Browse the catalog and start your first course.',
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
function showSetup(course) {
  const e = course.enrollment;
  const passMark = el('input', { type: 'number', min: 1, max: 100, value: e ? e.passMark : course.defaultPassMark });
  const engine = el('select', {}, el('option', { value: 'claude' }, 'claude'), el('option', { value: 'codex' }, 'codex'));
  engine.value = e ? e.engine : 'claude';
  const model = el('input', { type: 'text', value: e ? e.model : 'sonnet' });
  engine.addEventListener('change', () => { if (!e) model.value = engine.value === 'claude' ? 'sonnet' : ''; });
  const err = el('div', { class: 'error' });
  const go = el('button', { class: 'primary', onclick: async () => {
    try {
      await api(`/courses/${course.id}/enroll`, 'POST', { passMark: Number(passMark.value), engine: engine.value, model: model.value });
      location.hash = `#/course/${course.id}`;
    } catch (x) { err.textContent = x.message; }
  } }, e ? 'Save and continue' : 'Start');
  openModal(el('div', { class: 'setup' },
    el('h2', {}, `${course.icon} ${course.title}`),
    el('label', {}, 'Pass mark (1-100)', passMark),
    el('label', {}, 'Engine', engine),
    el('label', {}, 'Model', model),
    err, el('div', { class: 'modal-actions' }, go)));
}
