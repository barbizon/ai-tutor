/* ---------- the course page: header, actions and the syllabus ---------- */
const STEP_WORDS = { choice: ['check', 'checks'], short: ['quick answer', 'quick answers'], open: ['task', 'tasks'] };

function stepMixText(steps) {
  if (!steps) return 'AI-led lesson (no written steps)';
  const parts = [`${steps.total} steps`];
  for (const [type, [one, many]] of Object.entries(STEP_WORDS)) {
    const n = steps.byType[type];
    if (n) parts.push(`${n} ${n === 1 ? one : many}`);
  }
  return parts.join(' · ');
}

// "Week 3: Storage" -> ["Week 3", "Storage"]; any other title keeps its place number
function splitTitle(title, index) {
  const m = title.match(/^(Week \d+):\s*(.+)$/);
  return m ? [m[1], m[2]] : [String(index), title];
}

function list(cls, items) { return el('ul', { class: cls }, ...items.map((t) => el('li', {}, t))); }

function stateMark(state) {
  return state === 'passed' ? el('span', { class: 'syl-mark passed', title: 'Passed' }, '✓')
    : state === 'current' ? el('span', { class: 'syl-mark current', title: 'You are here' }, '●') : el('span', { class: 'syl-mark' });
}

function lessonRow(item, index, state) {
  const [num, title] = splitTitle(item.title, index);
  const detail = el('div', { class: 'syl-detail', hidden: true },
    item.outcomes.length ? el('div', {}, el('h4', {}, 'Outcomes'), list('syl-outcomes', item.outcomes)) : '',
    item.keyTerms.length ? el('div', {}, el('h4', {}, 'Key terms'), el('div', { class: 'chips' }, ...item.keyTerms.map((t) => chip(t)))) : '');
  const toggle = el('button', { class: 'syl-toggle', title: 'Show outcomes and key terms', ariaLabel: 'Show outcomes and key terms', ariaExpanded: 'false', onclick: () => {
    detail.hidden = !detail.hidden;
    toggle.setAttribute('aria-expanded', String(!detail.hidden));
    row.classList.toggle('open', !detail.hidden);
  } }, '⌄');
  toggle.hidden = item.outcomes.length === 0 && item.keyTerms.length === 0;
  const row = el('li', { class: 'syl-row ' + state },
    el('div', { class: 'syl-main' },
      stateMark(state), el('span', { class: 'syl-num' }, num),
      el('div', { class: 'syl-text' },
        el('strong', {}, title, item.gated && el('span', { class: 'chip gate', title: 'You must pass this lesson’s assessment to move on' }, 'Must pass')),
        el('span', { class: 'muted syl-mix' }, stepMixText(item.steps))),
      toggle),
    detail);
  return row;
}

function examRow(item, state) {
  const split = el('div', { class: 'rchips' }, ...Object.entries(item.rubricSplit ?? {}).map(([k, v]) => el('span', { class: 'rchip' }, `${k} ${v}`)));
  return el('li', { class: 'syl-row exam ' + state },
    el('div', { class: 'syl-main' }, stateMark(state), el('span', { class: 'syl-num' }, 'Exam'),
      el('div', { class: 'syl-text' }, el('strong', {}, item.title.replace(': ', ' — '), el('span', { class: 'chip gate', title: 'You must pass the exam to finish the module' }, 'Must pass')), split)));
}

// passed / current for the items of the learner's latest live run
function progressStates(syllabus, detail) {
  const states = {};
  if (!detail) return states;
  const order = syllabus.modules.flatMap((m) => m.items.map((i) => i.id));
  const at = order.indexOf(detail.enrollment.position);
  order.forEach((id, i) => {
    if (detail.gates[id] === 'passed') states[id] = 'passed';
    else if (id === detail.enrollment.position) states[id] = 'current';
    else if (detail.gates[id] === undefined && at >= 0 && i < at) states[id] = 'passed';   // ungated lessons before the current one
  });
  return states;
}

async function deleteCourseDialog(c) {
  const ok = await confirmModal({ title: 'Delete this course?', action: 'Delete course', danger: true,
    text: `"${c.title}" disappears for everyone. The files stay on the server, so an admin can restore the course by hand.` });
  if (!ok) return;
  await api(`/courses/${c.id}`, 'DELETE');
  location.hash = '#/all';
}

// "Delete forever" of an archived course: the server's facts, a red popup and a 10 second wait before the button works,
// unless the owner ticks that they understand
const FOREVER_WAIT = 10;
const FOREVER_DATE = { day: 'numeric', month: 'short', year: 'numeric' };

async function deleteForeverDialog(c, onDone) {
  const check = await api(`/courses/${c.id}/delete-check`);
  const days = check.daysAgo === 1 ? '1 day ago' : `${check.daysAgo} days ago`;
  const facts = el('ul', { class: 'forever-facts' },
    el('li', {}, check.unfinished > 0 ? el('strong', { class: 'forever-alert' }, `${check.unfinished} ${check.unfinished === 1 ? 'person has' : 'people have'} not finished it`) : 'Everyone who started it has finished'),
    el('li', {}, check.lastOpenedAt ? `Last opened: ${new Date(check.lastOpenedAt).toLocaleDateString('en-GB', FOREVER_DATE)} (${days})` : 'Never started'),
    el('li', {}, `${check.total} ${check.total === 1 ? 'person' : 'people'} took it in total`
      + (check.translations > 0 ? `, ${check.translations} ${check.translations === 1 ? 'translation stays' : 'translations stay'}` : '')));
  let timer;
  let left = FOREVER_WAIT;
  const go = el('button', { class: 'danger', disabled: true }, `Delete forever (${left})`);
  const err = el('div', { class: 'error' });
  const unlock = () => { clearInterval(timer); go.textContent = 'Delete forever'; go.disabled = false; };
  const sure = el('input', { type: 'checkbox', onchange: () => { if (sure.checked) unlock(); } });
  const close = openModal(el('div', { class: 'forever' },
    el('header', { class: 'forever-head' }, aura('challenging', 56), el('h2', {}, `Delete ${c.title} forever?`)),
    facts,
    el('p', {}, 'This cannot be undone. The course, its lessons, builds, ratings and approvals are erased. People who took it keep their history, marked Course was removed.'),
    el('label', { class: 'forever-sure' }, sure, ' I understand this cannot be undone. Delete without waiting.'),
    err,
    el('div', { class: 'modal-actions' }, el('button', { onclick: () => close() }, 'Keep the course'), go)));
  timer = setInterval(() => {
    if (!go.isConnected) { clearInterval(timer); return; }       // the popup was closed
    left--;
    if (left > 0) { go.textContent = `Delete forever (${left})`; return; }
    unlock();
  }, 1000);
  go.addEventListener('click', async () => {
    go.disabled = true;
    try { await api(`/courses/${c.id}/forever`, 'DELETE'); close(); onDone(); } catch (x) { err.textContent = x.message; go.disabled = false; }
  });
}

async function archiveCourse(c) {
  const ok = await confirmModal({ title: 'Archive this course?', action: 'Archive course',
    text: 'It disappears from All courses, so nobody new can start it. People already taking it can finish. You can unarchive it any time.' });
  if (!ok) return;
  await api(`/courses/${c.id}/archive`, 'POST');
  route();
}

async function showCourse(courses, courseId) {
  const c = courses.find((x) => x.id === courseId);
  if (!c) throw new Error('course not found');
  const [syllabus, builds] = await Promise.all([api(`/courses/${courseId}`), api('/builds').catch(() => [])]);
  const run = liveRuns(c).at(-1);
  const detail = run ? await api(`/enrollments/${run.id}`) : null;
  const states = progressStates(syllabus, detail);

  // learner buttons: Start / Continue and Start over; the file buttons sit in a small menu
  const actions = [run ? continueBtn(run.id) : !c.archived && el('button', { class: 'primary', onclick: () => showSetup(c) }, 'Start course')];
  if (run && !c.archived) actions.push(iconBtn(ICONS.restart, 'Start over (your current progress is kept)', () => showSetup(c)));
  actions.push(menu([...(run ? [['Download my progress', () => downloadProgress(run.id)]] : []), ['Restore my progress from a file', () => uploadProgress(c.id)]]));

  // the creator's and admins' tools: a separate bar above the hero, never shown to learners
  const translateJobs = builds.filter((b) => b.kind === 'translate' && b.sourceCourseId === c.id && b.phase !== 'published');
  const translateBtns = c.canEdit ? [...translateJobs.map((j) => el('button', { class: 'fill-steps', onclick: () => { location.hash = `#/builder/${j.id}`; } },
    `Translating into ${languageName(j.language)}${j.phase === 'review' ? ' · ready to review' : j.phase === 'stopped' ? ' · paused' : '…'} →`)),
    translateTargets(c, syllabus.translations).length > 0 && currentUser.canAuthor && el('button', { onclick: () => translateDialog(c, syllabus.translations) }, 'Translate…')] : [];
  const stepsBtn = stepsButton(c, builds.filter((b) => b.kind === 'fill-steps' && b.phase !== 'published'));
  const approver = c.approval && c.canApprove;
  const tools = (c.canEdit || approver) && el('section', { class: 'course-tools', ariaLabel: 'Course tools' },
    el('div', { class: 'ct-label' }, icon('shield', 16), el('strong', {}, 'Course tools'), el('span', { class: 'muted' }, c.mine ? 'You created this course' : c.canEdit ? 'Shown to admins' : 'Shown to approvers'),
      syllabus.creditsUsed !== null && chip(`Credits used ${fmtCredits(syllabus.creditsUsed)}`, 'plain')),
    approver && el('div', { class: 'ct-actions' }, el('button', { class: 'primary', onclick: () => approveCourse(c.id, () => route()) }, 'Approve'),
      c.approval.status === 'pending' && el('button', { class: 'danger-text', onclick: () => rejectModal(c.title, c.id, () => route()) }, 'Reject')),
    c.canEdit && el('div', { class: 'ct-actions' },
      el('button', { onclick: () => { location.hash = `#/insights/${c.id}`; } }, icon('progress', 15), ' Course insights'),
      stepsBtn, ...translateBtns,
      el('button', { onclick: () => { location.href = `/api/courses/${c.id}/export`; } }, 'Download course'),
      c.archived ? el('button', { onclick: async () => { await api(`/courses/${c.id}/unarchive`, 'POST'); route(); } }, 'Unarchive')
        : el('button', { onclick: () => archiveCourse(c) }, 'Archive course')),
    c.canEdit && (c.archived
      ? el('button', { class: 'danger-text delete-course', onclick: () => deleteForeverDialog(c, () => { location.hash = '#/archived'; }) }, icon('trash', 15), ' Delete forever')
      : el('button', { class: 'danger-text delete-course', onclick: () => deleteCourseDialog(c) }, icon('trash', 15), ' Delete course')));

  const lessons = syllabus.modules.flatMap((m) => m.items).filter((i) => i.kind === 'lesson').length;
  const hero = el('section', { class: 'course-hero' },
    el('div', { class: 'hero-icon' }, syllabus.icon),
    el('div', { class: 'hero-text' },
      el('h1', {}, syllabus.title),
      c.owner && el('p', { class: 'hero-by' }, `by ${c.mine ? 'you' : c.owner.name}`),
      el('div', { class: 'chips' }, c.approval && chip(approvalText(c.approval), c.approval.status === 'pending' ? 'wait' : 'bad'), currentBusiness?.assigned.some((a) => a.courseId === c.id) && chip(`Assigned by ${currentBusiness.name}`),
        languageChip(syllabus.language), syllabus.category && chip(syllabus.category, 'cat'), chip(syllabus.style === 'deep' ? 'Deep' : 'Practical'),
        chip(`${lessons} lessons`), chip(`Pass mark ${syllabus.defaultPassMark}`), estimateChip(syllabus), syllabus.rating.count > 0 && chip(ratingText(syllabus.rating))),
      run && el('div', { class: 'hero-rate' }, 'Your rating ', starPicker(syllabus.rating.mine, async (n) => { await api(`/courses/${c.id}/rating`, 'POST', { stars: n }); route(); })),
      c.archived && el('p', { class: 'hero-note' }, icon('archive', 16), ' This course is archived. Nobody new can start it.'),
      alsoIn(syllabus.translations),
      syllabus.description && el('p', { class: 'hero-desc' }, syllabus.description),
      syllabus.audience && el('p', { class: 'hero-aud' }, el('strong', {}, 'Who it is for: '), syllabus.audience)),
    el('div', { class: 'hero-actions' }, ...actions));
  hero.style.setProperty('--course', syllabus.color);

  let n = 0;
  const modules = syllabus.modules.map((m, mi) => el('section', { class: 'syl-module' },
    el('h2', {}, el('span', { class: 'syl-modnum' }, `Module ${mi + 1}`), m.title),
    m.outcomes.length ? list('syl-outcomes', m.outcomes) : '',
    el('ol', { class: 'syl-list' }, ...m.items.map((i) => i.kind === 'exam' ? examRow(i, states[i.id] ?? '') : lessonRow(i, ++n, states[i.id] ?? '')))));

  return [c.archived ? el('a', { class: 'back-link', href: '#/archived' }, '← Archived') : el('a', { class: 'back-link', href: '#/all' }, '← All courses'), tools, hero, el('div', { class: 'syl' }, ...modules)];
}
