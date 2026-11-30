/* ---------- screens: my courses, all courses, recycle bin ---------- */
// archived courses leave All courses (their editors find them under Archived), and so do courses the user can no longer see but has runs of
const inCatalog = (c) => !c.archived && c.visible;
const archivedMine = (courses) => courses.filter((c) => c.archived && c.canEdit);
const liveRuns = (c) => c.runs.filter((r) => !r.binnedAt);
const binRuns = (c) => c.runs.filter((r) => r.binnedAt);   // runs come oldest first
const runLabel = (r) => `Take ${r.runNumber} · started ${new Date(r.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;

// the navigation shared by every catalog-style screen (and the builder's full-height page)
function navSidebar(active, courses) {
  const insightsId = courses.find((c) => c.canEdit)?.id ?? '';
  const counts = { my: courses.reduce((n, c) => n + liveRuns(c).length, 0), all: courses.filter(inCatalog).length, bin: courses.reduce((n, c) => n + binRuns(c).length, 0), archived: archivedMine(courses).length };
  const link = (key, ic, label) => el('a', { class: 'nav-link' + (key === active ? ' active' : ''), href: `#/${key}`, title: label },
    el('span', { class: 'nav-icon' }, icon(ic)), el('span', { class: 'nav-label' }, label), el('span', { class: 'badge' }, String(counts[key])));
  return el('nav', {},
    sidebarHead(wordmark()),
    // learning for everyone, the Course builder for Team Authors and admins; then, only for those who have them, the management tools
    el('div', { class: 'nav' }, link('my', 'course', 'My courses'), link('all', 'book', 'All courses'),
      currentUser.canAuthor && el('a', { class: 'nav-link' + (active === 'builder' ? ' active' : ''), href: '#/builder', title: 'Course builder' },
        el('span', { class: 'nav-icon' }, icon('practice')), el('span', { class: 'nav-label' }, 'Course builder'), runningBadge()),
      currentBusiness?.role === 'admin' && teamLink(active === 'team'),
      link('bin', 'trash', 'Recycle bin')),
    manageNav(active, insightsId, counts, link),
    el('div', { class: 'sb-bottom' }, creditMeter('side'), userBlock()));
}

// the second group: course insights and archive for course creators, Teams and Admin for platform admins; hidden when the user has none of them
function manageNav(active, insightsId, counts, link) {
  const items = [
    insightsId && el('a', { class: 'nav-link' + (active === 'insights' ? ' active' : ''), href: `#/insights/${insightsId}`, title: 'Course insights' },
      el('span', { class: 'nav-icon' }, icon('progress')), el('span', { class: 'nav-label' }, 'Course insights')),
    counts.archived > 0 && link('archived', 'archive', 'Archived'),
    currentUser.admin && teamsLink(active === 'teams'),
    currentUser.admin && el('a', { class: 'nav-link' + (active === 'admin' ? ' active' : ''), href: '#/admin', title: 'Admin' },
      el('span', { class: 'nav-icon' }, icon('shield')), el('span', { class: 'nav-label' }, 'Admin')),
  ].filter(Boolean);
  return items.length ? el('div', { class: 'nav nav-manage' }, el('div', { class: 'nav-group' }, 'Manage'), ...items) : null;
}

function teamLink(active) {
  const ic = el('span', { class: 'nav-icon' });
  ic.innerHTML = PEOPLE_ICON;
  return el('a', { class: 'nav-link' + (active ? ' active' : ''), href: '#/team', title: 'My Team' }, ic, el('span', { class: 'nav-label' }, 'My Team'));
}

// platform admins: every team on the platform
function teamsLink(active) {
  return el('a', { class: 'nav-link' + (active ? ' active' : ''), href: '#/teams', title: 'Teams' },
    el('span', { class: 'nav-icon' }, icon('profile')), el('span', { class: 'nav-label' }, 'Teams'));
}

// bottom of the sidebar: who is signed in and the Log off button (an icon in the rail)
function userBlock() {
  const out = el('button', { class: 'logoff', title: 'Log off', ariaLabel: 'Log off', onclick: logOff },
    el('span', { class: 'logoff-icon' }), el('span', { class: 'logoff-label' }, 'Log off'));
  out.firstChild.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>';
  const who = el('a', { class: 'user-btn', href: '#/profile', title: `${currentUser.name} · ${currentUser.email} — your page` },
    el('div', { class: 'user-avatar' }, currentUser.name.trim().charAt(0).toUpperCase()),
    el('div', { class: 'user-text' }, el('strong', {}, currentUser.name), el('span', { class: 'muted' }, currentUser.email)));
  return el('div', { class: 'sb-user' }, who, out);
}

// courses being written in the background: a live count on the Course builder link, hidden when none
function runningBadge() {
  const badge = el('span', { class: 'badge running', hidden: true, title: 'Courses the AI is writing now' });
  const refresh = async () => {
    if (!badge.isConnected && badge.dataset.seen) return;          // the sidebar was replaced: stop polling
    badge.dataset.seen = '1';
    try {
      const n = (await api('/builds')).filter((b) => b.phase === 'generating').length;
      badge.textContent = String(n);
      badge.hidden = n === 0;
    } catch { /* keep the last count */ }
    setTimeout(refresh, 10000);
  };
  setTimeout(refresh, 0);
  return badge;
}

function shell(active, courses, content) {
  return layout(navSidebar(active, courses), el('main', { class: 'content' }, ...content));
}

function header(title, subtitle) {
  return el('header', { class: 'page-head' }, el('h1', {}, title), el('p', { class: 'muted' }, subtitle));
}

function empty(emoji, title, text, button) {
  return el('div', { class: 'empty' }, el('div', { class: 'empty-icon' }, icon(emoji, 44)), el('h2', {}, title), el('p', { class: 'muted' }, text), button || '');
}

// link: the cover and the title open the course page
function card(c, { badge, label, body, actions, link }) {
  const title = link ? el('a', { class: 'plain-link', href: `#/course/${c.id}` }, c.title) : c.title;
  const node = el('article', { class: 'card' }, cover(c), el('div', { class: 'card-body' }, el('h2', {}, title, label && el('span', { class: 'run-label' }, label)), ...body), el('div', { class: 'card-actions' }, ...actions));
  if (link) { node.firstChild.classList.add('clickable'); node.firstChild.addEventListener('click', () => { location.hash = `#/course/${c.id}`; }); }
  if (badge) node.firstChild.append(badge);
  return node;
}

// square ghost button with an inline SVG icon; the label shows as a tooltip and is read by screen readers
const ICONS = {
  restart: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
  book: `<path d="${BRAND_ICONS.book}"/>`,
  insights: `<path d="${BRAND_ICONS.progress}"/>`,
};
function iconBtn(paths, label, onclick) {
  const b = el('button', { class: 'icon-btn', title: label, ariaLabel: label, onclick });
  b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  return b;
}

const continueBtn = (eid) => el('button', { class: 'primary', onclick: () => { location.hash = `#/run/${eid}`; } }, 'Continue');
const restoreBtn = (eid, reload) => el('button', { class: 'primary', onclick: async () => { await api(`/enrollments/${eid}/restore`, 'POST'); reload(); } }, 'Restore');

// "Download my data": the browser saves the run's whole folder as one file
function downloadProgress(runId) { location.href = `/api/enrollments/${runId}/export`; }

// "Upload progress": pick a downloaded file, it comes back as a new run. courseId null: the course the file says.
function uploadProgress(courseId) {
  const input = el('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    try {
      const body = JSON.parse(await input.files[0].text());
      const created = await api(`/courses/${encodeURIComponent(courseId ?? body?.courseId)}/progress`, 'POST', body);
      location.hash = `#/run/${created.id}`;
    } catch (x) { notice('The upload did not work', x instanceof SyntaxError ? 'This is not a progress file.' : x.message); }
  });
  input.click();
}

function progressBlock(r) {
  return [el('p', { class: 'position' }, positionText(r)), progressBar(r.passedGates, r.gatedCount)];
}

function statTile(label, value, sub) {
  return el('div', { class: 'stat' }, el('span', { class: 'stat-label' }, label), el('strong', {}, value), sub && el('span', { class: 'muted stat-sub' }, sub));
}

function ring(pct, color) {
  const r = el('div', { class: 'ring', title: `${pct}% of the course passed` }, el('span', {}, pct + '%'));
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

const STATUS_LABEL = { passed: 'Passed', retest: 'Try again', 'in-progress': 'In progress', 'not-started': 'Not started' };

function gradesTable(c) {
  const head = el('div', { class: 'grow ghead' }, ...['Lesson', 'Attempts', 'Latest score', 'Score breakdown', 'Best', 'Status'].map((t) => el('span', {}, t)));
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
    c.notStartedCount ? el('p', { class: 'muted not-started' }, `+ ${c.notStartedCount} not started`) : '',
    tasksList(c));
}

// every graded task with its tries on the way; one below the pass mark can be answered again (the best grade counts)
function tasksList(c) {
  if (!c.tasks?.length) return '';
  return el('div', { class: 'task-grades' }, el('h4', {}, 'Tasks'),
    ...c.tasks.map((t) => el('div', { class: 'task-grade' },
      el('span', { class: t.passed ? 'ok' : 'bad' }, t.passed ? '✓' : '✗'),
      el('span', { class: 'tg-title' }, t.title, el('span', { class: 'muted' }, ` · ${t.itemTitle.replace(': ', ' — ')}`)),
      el('span', { class: 'tg-tries' }, t.best === null ? 'skipped' : t.tries.length > 1 ? `${t.tries.join(' → ')} · best ${t.best}` : String(t.best)),
      t.canRaise ? el('a', { class: 'tg-link', href: `#/task/${c.id}/${t.itemId}/${t.stepId}` }, 'Try again') : el('span'))),
    // one Week review link per lesson the learner has finished
    el('div', { class: 'week-links' }, ...[...new Map(c.tasks.filter((t) => t.weekReview).map((t) => [t.itemId, t.itemTitle])).entries()].map(([itemId, title]) =>
      el('a', { class: 'tg-link', href: `#/week/${c.id}/${itemId}` }, `Week review · ${title.replace(': ', ' — ')}`))));
}

function dashCard(c, full, reload) {
  const course = full.find((x) => x.id === c.courseId);
  const stage = c.stage && stageStepper({ stage: c.stage, enrollment: { passMark: c.passMark } });
  const where = el('section', { class: 'where' },
    el('h3', {}, 'Where you stopped'),
    el('p', { class: 'where-at' }, el('strong', {}, c.position.title ? c.position.title.replace(': ', ' — ') : 'Completed'),
      c.position.moduleTitle && el('span', { class: 'muted' }, ` · ${c.position.moduleTitle}`)),
    stage || '',
    c.stoppedAt && el('blockquote', { class: 'quote' }, c.stoppedAt));
  const head = el('header', { class: 'dash-head' },
    el('a', { class: 'dash-icon plain-link', href: `#/course/${c.id}`, title: 'Syllabus' }, c.icon),
    el('div', { class: 'dash-title' }, el('h2', {}, el('a', { class: 'plain-link', href: `#/course/${c.id}` }, c.title), c.runCount > 1 && el('span', { class: 'run-label' }, runLabel(c))),
      el('div', { class: 'chips' }, chip(`Pass mark ${c.passMark}`), chip(`${c.passed} of ${c.gated} assessments`), chip(`Active ${timeAgo(c.lastActivityAt)}`))),
    ring(c.percent, c.color),
    el('div', { class: 'dash-actions' }, continueBtn(c.id), c.reviewCount > 0 && reviewBtn(c.id, c.reviewCount), c.completed && certificateBtn(c.id), menu([
      ['Change pass mark', () => showSetup({ ...course, enrollment: { id: c.id, passMark: c.passMark, engine: c.engine } })],
      ['Download my progress', () => downloadProgress(c.id)],
      ['Move to Recycle bin', async () => { await api(`/enrollments/${c.id}/bin`, 'POST'); reload(); }],
    ])));
  const node = el('article', { class: 'dash-card' }, head, where,
    el('section', {}, el('h3', {}, 'Grades'), gradesTable(c)));
  node.style.setProperty('--course', c.color);
  return node;
}

// a run of a course that was deleted forever: only its history is left
function removedCard(r, reload) {
  const when = new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const node = el('article', { class: 'dash-card removed' },
    el('header', { class: 'dash-head' },
      el('div', { class: 'dash-icon' }, r.icon),
      el('div', { class: 'dash-title' }, el('h2', {}, r.title),
        el('div', { class: 'chips' }, chip(`Course was removed on ${when}`, 'plain'), r.grades.length > 0 && chip(`Last grades: ${r.grades.join(', ')}`))),
      el('div', { class: 'dash-actions' }, el('button', { onclick: () => downloadProgress(r.id) }, 'Download my progress'),
        el('button', { onclick: async () => { await api(`/enrollments/${r.id}/bin`, 'POST'); reload(); } }, 'Move to Recycle bin'))));
  node.style.setProperty('--course', r.color);
  return node;
}

// "Assigned by <company>": assigned courses that are not started or still running
function assignedSection(courses) {
  if (!currentBusiness) return '';
  const cards = currentBusiness.assigned.flatMap((a) => {
    const c = courses.find((x) => x.id === a.courseId);
    const run = c && liveRuns(c).at(-1);
    if (!c || (run && !run.positionTitle)) return [];      // gone, or completed
    const body = run ? [...progressBlock(run)] : [el('p', { class: 'desc' }, c.description), el('div', { class: 'chips' }, chip(`${c.itemCount} lessons`), chip(`Pass mark ${c.defaultPassMark}`), estimateChip(c))];
    return [card(c, { badge: el('span', { class: 'ribbon assigned' }, run ? 'In progress' : 'Not started'), body, link: true,
      actions: [run ? continueBtn(run.id) : el('button', { class: 'primary', onclick: () => showSetup(c) }, 'Start course')] })];
  });
  return cards.length ? el('section', { class: 'assigned-section' },
    el('h2', { class: 'section-title' }, `Assigned by ${currentBusiness.name}`), el('div', { class: 'grid' }, ...cards)) : '';
}

async function showMy(courses, reload) {
  const dash = await api('/dashboard');
  const s = dash.summary;
  const strip = el('div', { class: 'stats' },
    statTile('Courses in progress', String(s.coursesInProgress)),
    statTile('Assessments passed', `${s.gatesPassed} / ${s.gatesTotal}`),
    statTile('Average score', s.averageScore === null ? '—' : String(s.averageScore), 'latest assessments'),
    statTile('Last active', s.lastActivityAt ? timeAgo(s.lastActivityAt) : '—'));
  const list = el('div', { class: 'dash-list' }, ...dash.courses.map((c) => dashCard(c, courses, reload)), ...dash.removed.map((r) => removedCard(r, reload)));
  const assigned = assignedSection(courses);
  const upload = el('button', { class: 'upload-progress', onclick: () => uploadProgress(null),
    title: 'Pick a file you saved with “Download my progress”. The course in that file comes back to My courses, where you left off.' }, 'Restore a course from a file');
  return [header('My courses', 'Pick up where you left off.'), el('div', { class: 'page-tools' }, upload), assigned,
    dash.courses.length || dash.removed.length ? el('div', {}, strip, list) : assigned ? '' : empty('course', 'Nothing on your list yet', 'Browse All courses and start your first one.',
      el('button', { class: 'primary', onclick: () => { location.hash = '#/all'; } }, 'Browse All courses'))];
}

const CATEGORY_KEY = 'ai-tutor.category-filter';
const LANGUAGE_KEY = 'ai-tutor.language-filter';

// the steps-job link of a course (or the offer to add the missing steps); null when there is nothing to do
// "by <name>" under a course title; "by you" for the learner's own courses
const ownerLine = (c) => c.owner ? el('p', { class: 'by' }, `by ${c.mine ? 'you' : c.owner.name}`) : '';

function stepsButton(c, stepJobs) {
  const job = c.canEdit ? stepJobs.find((b) => b.courseId === c.id) : null;
  if (job) {
    const label = job.phase === 'review' ? 'Written steps ready to review →'
      : job.phase === 'stopped' ? `Writing steps paused (${job.progress.done}/${job.progress.total}) →`
      : `Writing steps… ${job.progress.done}/${job.progress.total} →`;
    return el('button', { class: 'fill-steps', onclick: () => { location.hash = `#/builder/${job.id}`; } }, label);
  }
  return c.canEdit && c.missingSteps > 0 ? el('button', { class: 'fill-steps', onclick: () => fillStepsDialog(c) }, `Write steps for ${c.missingSteps} lesson${c.missingSteps === 1 ? '' : 's'}`) : null;
}

async function showAll(courses, reload) {
  // a steps job already exists for a course: link to it instead of offering a second one
  let stepJobs = [];
  try { stepJobs = (await api('/builds')).filter((b) => b.kind === 'fill-steps' && b.phase !== 'published'); } catch { /* the cards still render */ }
  const grid = el('div', { class: 'grid' });
  // the language pick is remembered per browser; the first time it is the user's course language
  let lang = currentUser.courseLanguage;
  try { const saved = localStorage.getItem(LANGUAGE_KEY); if (saved === 'all' || COURSE_LANGUAGES.some(([c]) => c === saved)) lang = saved; } catch { /* no storage */ }
  let selected = '';
  try { selected = localStorage.getItem(CATEGORY_KEY) ?? ''; } catch { /* no storage */ }
  const filters = el('div', { class: 'cat-filter' });
  const noneNote = empty('book', 'No courses in this language', 'Pick another language above.');
  // shows the cards of the chosen language; the category chips list the categories of those cards
  const draw = () => {
    const inLang = (c) => lang === 'all' || c.language === lang;
    const categories = [...new Set(courses.filter((c) => inCatalog(c) && inLang(c)).map((c) => c.category).filter(Boolean))].sort();
    if (!categories.includes(selected)) selected = '';
    for (const card of grid.children) {
      card.hidden = (lang !== 'all' && card.dataset.language !== lang) || (selected !== '' && card.dataset.category !== selected);
      const badge = card.querySelector('.chip.lang');
      badge.hidden = lang !== 'all' && card.dataset.language === currentUser.courseLanguage;
    }
    noneNote.hidden = !courses.some(inCatalog) || courses.some((c) => inCatalog(c) && inLang(c));
    filters.replaceChildren(...(categories.length >= 2 ? ['', ...categories] : []).map((name) => {
      const b = el('button', { class: 'cat-chip' + (name === selected ? ' active' : ''), onclick: () => {
        selected = name;
        try { localStorage.setItem(CATEGORY_KEY, name); } catch { /* no storage */ }
        draw();
      } }, name || 'All');
      return b;
    }));
  };
  const picker = languagePicker(lang, (v) => {
    lang = v;
    try { localStorage.setItem(LANGUAGE_KEY, v); } catch { /* no storage */ }
    draw();
  });
  for (const c of courses.filter(inCatalog)) {
    const live = liveRuns(c), binned = binRuns(c);
    let badge = null, actions = [el('button', { class: 'primary', onclick: () => showSetup(c) }, 'Start course')];
    if (live.length) {
      badge = el('span', { class: 'ribbon' }, '✓ In My courses');
      actions = [continueBtn(live.at(-1).id), iconBtn(ICONS.restart, 'Start over (your current progress is kept)', () => showSetup(c))];
    } else if (binned.length) {
      badge = el('span', { class: 'ribbon bin' }, 'In recycle bin');
      actions = [restoreBtn(binned.at(-1).id, reload)];
    }
    actions.push(iconBtn(ICONS.book, 'Syllabus', () => { location.hash = `#/course/${c.id}`; }));
    if (c.canEdit) actions.push(iconBtn(ICONS.insights, 'Course insights', () => { location.hash = `#/insights/${c.id}`; }));
    const stepsBtn = stepsButton(c, stepJobs);
    if (stepsBtn) actions.push(stepsBtn);
    grid.append(card(c, {
      badge,
      body: [el('p', { class: 'desc' }, c.description), ownerLine(c),
        el('div', { class: 'chips' }, c.approval && chip(approvalText(c.approval), c.approval.status === 'pending' ? 'wait' : 'bad'), c.team && chip('Team course', 'role'), languageChip(c.language), c.category && chip(c.category, 'cat'), chip(c.style === 'deep' ? 'Deep' : 'Practical'), chip(`${c.itemCount} lessons`), chip(`Pass mark ${c.defaultPassMark}`), estimateChip(c), c.rating.count > 0 && chip(ratingText(c.rating), 'rating-chip'))],
      actions, link: true,
    }));
    grid.lastChild.dataset.category = c.category;
    grid.lastChild.dataset.language = c.language;
  }
  draw();
  return [header('All courses', 'Everything you can learn here.'),
    courses.some(inCatalog) ? el('div', { class: 'lang-bar' }, picker) : '', filters,
    courses.some(inCatalog) ? el('div', {}, grid, noneNote) :  empty('book', 'No courses yet', 'Courses created in the Course builder will show up here.')];
}

async function showBin(courses, reload) {
  const binned = courses.flatMap((c) => binRuns(c).map((r) => ({ c, r })));
  const grid = el('div', { class: 'grid' });
  for (const { c, r } of binned) {
    grid.append(card(c, {
      label: runLabel(r),
      body: [...progressBlock(r), el('div', { class: 'chips' }, chip(`Moved to the bin ${timeAgo(r.binnedAt)}`))],
      actions: [restoreBtn(r.id, reload), el('button', { class: 'danger-text', onclick: async () => {
        const ok = await confirmModal({ title: 'Delete forever?', action: 'Delete forever', danger: true,
          text: `"${c.title}" (${runLabel(r)}) and all of its progress, scores and messages will be permanently removed. This cannot be undone.` });
        if (ok) { await api(`/enrollments/${r.id}`, 'DELETE'); reload(); }
      } }, 'Delete forever')],
    }));
  }
  return [header('Recycle bin', 'Courses in the bin keep their progress until you delete them.'),
    binned.length ? grid : empty('trash', 'The bin is empty', 'Courses you move here keep their progress and can be restored any time.')];
}

// the archived courses the user created (all of them for an admin): nobody new can start them
async function showArchived(courses, reload) {
  const list = archivedMine(courses);
  const grid = el('div', { class: 'grid' });
  for (const c of list) {
    grid.append(card(c, {
      badge: el('span', { class: 'ribbon bin' }, 'Archived'),
      body: [el('p', { class: 'desc' }, c.description), ownerLine(c),
        el('div', { class: 'chips' }, languageChip(c.language, true), c.category && chip(c.category, 'cat'), chip(`${c.itemCount} lessons`), c.rating.count > 0 && chip(ratingText(c.rating), 'rating-chip'))],
      actions: [el('button', { class: 'primary', onclick: async () => { await api(`/courses/${c.id}/unarchive`, 'POST'); reload(); } }, 'Unarchive'),
        iconBtn(ICONS.book, 'Syllabus', () => { location.hash = `#/course/${c.id}`; }),
        iconBtn(ICONS.insights, 'Course insights', () => { location.hash = `#/insights/${c.id}`; }),
        c.canEdit && el('button', { class: 'icon-btn icon-danger', title: 'Delete forever', ariaLabel: 'Delete forever', onclick: () => deleteForeverDialog(c, reload) }, icon('trash', 18))],
      link: true,
    }));
  }
  return [header('Archived', 'Hidden from All courses. People already taking them can finish.'),
    list.length ? grid : empty('archive', 'Nothing archived', 'Archive a course from its page to hide it from All courses.')];
}

// Add credits: the plans as cards plus "Ask for a different amount"; choosing sends a request the admin approves (no payment yet).
// Team members who are not Team admins can only ask for an amount: the request goes to their Team admin and the platform admin.
async function showCredits() {
  if (!currentUser.credits) { location.hash = '#/my'; return []; }
  await refreshCredits();
  const c = currentUser.credits;
  const plans = await api('/plans');
  const what = c.team ? `${c.team} team credits` : 'your credits';
  const head = header('Add credits', `Credits pay for every AI reply. You have ${fmtCredits(c.balance)} in ${what} now.`);
  if (currentUser.admin) {      // an admin adds credits to their own wallet directly (the gift route), no request
    const input = el('input', { type: 'number', min: '1', step: '1', value: '1000', 'aria-label': 'Credits to add' });
    const err = el('p', { class: 'muted' });
    return [head, el('form', { class: 'panel credit-state', onsubmit: async (e) => {
      e.preventDefault();
      try { await api('/admin/gift', 'POST', { userId: currentUser.id, credits: Number(input.value) }); await refreshCredits(); route(); } catch (x) { err.textContent = x.message; }
    } }, el('strong', {}, 'Add credits to yourself'), el('p', { class: 'muted' }, 'As an admin you add credits directly; no request is needed.'),
      input, el('button', { class: 'primary', type: 'submit' }, 'Add credits'), err)];
  }
  const member = !c.canRequest;
  const sentence = el('p', { class: 'estimate-line' });
  const say = (credits, est, perLesson) => { sentence.textContent = estimateSentence(credits, est, perLesson); };
  const perCredit = c.perCredit;
  const estOf = (credits) => ({ tutorReplies: perCredit.tutorReplies === null ? null : credits * perCredit.tutorReplies, gradedAnswers: perCredit.gradedAnswers === null ? null : credits * perCredit.gradedAnswers });

  // "Ask for a different amount": credits and a note; the price is credits / 100 dollars
  const amount = el('input', { type: 'number', min: '1', max: '1000000', step: '1', placeholder: 'Credits', 'aria-label': 'Credits' });
  const note = el('input', { type: 'text', maxLength: 200, placeholder: 'Note (optional)', 'aria-label': 'Note' });
  const price = el('span', { class: 'muted custom-price' });
  const formErr = el('div', { class: 'error' });
  amount.addEventListener('input', () => {
    const n = Number(amount.value);
    price.textContent = n > 0 ? `= ${usd(Math.round(n) / 100)}` : '';
    say(n, estOf(n), perCredit.repliesPerLesson);
  });
  const send = async (e) => {
    e.preventDefault(); formErr.textContent = '';
    try { currentUser.credits = await api('/credits/request', 'POST', { credits: Number(amount.value), note: note.value }); paintCredits(); draw(); }
    catch (x) { formErr.textContent = x.message; }
  };
  const custom = el('form', { class: 'panel credit-custom', onsubmit: send },
    el('h2', {}, member ? 'Ask for more credits' : 'Ask for a different amount'),
    el('p', { class: 'muted' }, member ? `${c.team} pays for the AI. Your Team admin and the platform admin will see your request; the team gets the credits when the platform admin confirms.` : 'Not one of the plans? Ask for the number of credits you need (100 credits = $1).'),
    el('div', { class: 'custom-row' }, el('label', {}, 'Credits', amount), price, el('label', { class: 'custom-note' }, 'Note', note)),
    formErr, el('div', {}, el('button', { class: 'primary', type: 'submit' }, member ? 'Ask for more credits' : 'Ask for this amount')));

  const body = el('div', {});
  const draw = () => {
    const cur = currentUser.credits;
    if (cur.pending) {
      body.replaceChildren(el('section', { class: 'panel credit-state' }, ...(member
        ? [el('strong', {}, 'Request sent'), el('p', { class: 'muted' }, `Your team already asked for more credits on ${new Date(cur.pending.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.`)]
        : [el('strong', {}, 'Request sent'), el('p', { class: 'muted' }, `${cur.pending.plan}${cur.pending.plan.startsWith('Custom') ? '' : ' plan'}. Credits are added when the admin confirms.`)])));
      return;
    }
    const hint = (p) => say(p.credits, p.estimates, p.repliesPerLesson);
    body.replaceChildren(...(member ? [] : [el('div', { class: 'plan-grid' }, ...plans.map((p) => el('article', { class: 'plan-card', tabindex: 0, onmouseenter: () => hint(p), onfocusin: () => hint(p) },
      el('h2', {}, p.name), el('div', { class: 'plan-credits' }, `${p.credits.toLocaleString('en')} credits`), el('div', { class: 'plan-price muted' }, planPriceText(p)),
      p.estimates.tutorReplies !== null && el('div', { class: 'plan-estimate muted' }, `≈ ${p.estimates.tutorReplies.toLocaleString('en')} tutor replies` + (p.estimates.gradedAnswers !== null ? ` or ≈ ${p.estimates.gradedAnswers.toLocaleString('en')} graded answers` : '')),
      el('button', { class: 'primary', onclick: async () => {
        hint(p);
        try { currentUser.credits = await api('/credits/request', 'POST', { planId: p.id }); paintCredits(); draw(); }
        catch (x) { notice('That did not work', x.message); }
      } }, `Choose ${p.name}`)))),
      plans.length ? '' : el('p', { class: 'muted' }, 'No plans are set up yet. Ask the admin.')]), sentence, custom);
  };
  draw();
  return [head, body];
}

const SCREENS = { my: showMy, all: showAll, bin: showBin, archived: showArchived, teams: () => showTeams(), profile: () => showProfile(), credits: () => showCredits() };

async function showCatalog(screen, courseId, companyId) {
  const courses = await api('/courses');
  const content = screen === 'start' ? await showStart(courses, courseId, companyId)
    : screen === 'admin' ? (companyId ? await showTeam(courses, courseId, companyId) : await showAdmin())
    : screen === 'team' ? await showTeam(courses, courseId)
    : screen === 'insights' ? await showInsights(courses, courseId)
    : screen === 'review' ? await showReview(courses, courseId)
    : screen === 'task' ? await showTask(courses, ...courseId)
    : screen === 'week' ? await showWeek(courses, ...courseId)
    : screen === 'certificate' ? await showCertificate(courses, courseId)
    : screen === 'course' ? await showCourse(courses, courseId) : await SCREENS[screen](courses, () => showCatalog(screen));
  const active = screen === 'course' || screen === 'start' ? 'all' : screen === 'review' || screen === 'certificate' || screen === 'task' || screen === 'week' ? 'my'
    : screen === 'admin' && companyId ? 'teams' : screen;
  app.replaceChildren(shell(active, courses, content));
}

/* the start page: one question with a slider, then the course begins. With a run id it changes that run's pass mark. */
// opens the start page (course.enrollment set: the pass mark of that run). onSave is no longer needed: the page goes back to the run.
function showSetup(course) {
  location.hash = course.enrollment ? `#/start/${course.id}/${course.enrollment.id}` : `#/start/${course.id}`;
}

const passWord = (v) => v >= 90 ? 'Strict: you master each lesson before moving on.'
  : v >= 75 ? 'Balanced: solid understanding, a little practice.' : 'Relaxed: the main ideas are enough to move on.';

// "This course needs about 180 credits. You have 420." and, when it is more, a warning with a way to ask for more; never blocks
function creditsNote(course) {
  const cr = currentUser.credits;
  const n = cr && !currentUser.admin ? startCreditsNote(course.estimatedCredits, cr.balance) : null;
  if (!n) return '';
  return el('div', { class: 'start-credits' + (n.short ? ' short' : '') }, el('p', {}, n.text),
    n.short && el('p', { class: 'start-credits-warn' }, n.warning + ' ', el('a', { href: '#/credits' }, 'Ask for more credits')));
}

async function showStart(courses, courseId, runId) {
  const course = courses.find((c) => c.id === courseId);
  if (!course) throw new Error('course not found');
  const run = runId ? (await api(`/enrollments/${runId}`)).enrollment : null;
  const value = el('div', { class: 'start-value' });
  const word = el('p', { class: 'muted start-word' });
  const slider = el('input', { type: 'range', min: 50, max: 100, step: 5, value: run ? run.passMark : course.defaultPassMark});
  slider.setAttribute('aria-label', 'Pass mark');
  const show = () => { value.textContent = `${slider.value}%`; word.textContent = passWord(Number(slider.value)); };
  slider.addEventListener('input', show);
  show();
  const err = el('div', { class: 'error' });
  const go = el('button', { class: 'primary start-go', onclick: async () => {
    err.textContent = '';
    try {
      if (run) { await api(`/enrollments/${run.id}/settings`, 'PATCH', { passMark: Number(slider.value) }); location.hash = `#/run/${run.id}`; return; }
      const created = await api(`/courses/${course.id}/enroll`, 'POST', { passMark: Number(slider.value) });
      location.hash = `#/run/${created.id}`;
    } catch (x) { err.textContent = x.message; }
  } }, run ? 'Save and continue' : 'Start course');
  const card = el('section', { class: 'start-card' },
    el('div', { class: 'start-icon' }, course.icon),
    el('p', { class: 'muted start-course' }, course.title, ' ', languageChip(course.language)),
    alsoIn(course.translations),
    el('h1', {}, 'What score do you need to pass a lesson?'),
    value, slider,
    el('div', { class: 'start-scale muted' }, el('span', {}, '50%'), el('span', {}, '100%')),
    word, creditsNote(course), err, go);
  card.style.setProperty('--course', course.color);
  return [el('a', { class: 'back-link', href: run ? `#/run/${run.id}` : `#/course/${course.id}` }, run ? '← Back to my course' : '← Syllabus'), card];
}
