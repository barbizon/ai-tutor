/* ---------- business accounts: the Team page (admins), a member's page, and the sidebar user menu ---------- */
const PEOPLE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';

function fmtTime(sec) {
  if (!sec) return '—';
  if (sec < 60) return `${Math.round(sec)} s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min`;
}

const when = (iso) => iso ? timeAgo(iso) : '—';
const dash = (v, suffix = '') => v === null || v === undefined ? '—' : v + suffix;

// small modal that only tells the user something (errors from the server)
function notice(title, text) {
  const close = openModal(el('div', {}, el('h2', {}, title), el('p', { class: 'muted' }, text),
    el('div', { class: 'modal-actions' }, el('button', { class: 'primary', onclick: () => close() }, 'OK'))));
}

/* ---- the user's page: appearance, and their team (join / create / leave) ---- */
function showProfile() {
  let theme = 'system';
  try { theme = localStorage.getItem(THEME_KEY) || 'system'; } catch { /* no storage */ }
  const choice = el('div', { class: 'theme-choice' });
  const draw = () => choice.replaceChildren(...[['system', 'Like my device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, label]) =>
    el('button', { type: 'button', class: k === theme ? 'active' : '', onclick: () => {
      theme = k;
      try { if (k === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, k); } catch { /* no storage */ }
      applyTheme(k); draw();
    } }, label)));
  draw();
  return [header(currentUser.name, currentUser.email),
    el('section', { class: 'panel profile-panel' }, el('h2', {}, 'Appearance'),
      el('p', { class: 'muted' }, 'Light or dark screens. Saved in this browser.'), choice),
    el('section', { class: 'panel profile-panel' }, el('h2', {}, 'Course language'),
      el('p', { class: 'muted' }, 'All courses shows the courses in this language.'), courseLanguageSelect()),
    el('section', { class: 'panel profile-panel' }, el('h2', {}, 'Plan'), el('p', {}, planText())),
    el('section', { class: 'panel profile-panel profile-team' }, ...teamSection())];
}

// the learner's course language: saved at once
function courseLanguageSelect() {
  const s = el('select', { class: 'lang-select', onchange: async () => {
    try { await api('/profile/language', 'POST', { language: s.value }); currentUser.courseLanguage = s.value; }
    catch (x) { s.value = currentUser.courseLanguage; notice('That did not work', x.message); }
  } }, ...COURSE_LANGUAGES.map(([code, name]) => el('option', { value: code }, name)));
  s.setAttribute('aria-label', 'Course language');
  s.value = currentUser.courseLanguage;
  return s;
}

// "Plan: Plus (waiting for the admin)" while a request of the user's own wallet is open, else the plan on the account
function planText() {
  const c = currentUser.credits;
  return c?.pending && !c.team ? `Plan: ${c.pending.plan} (waiting for the admin)` : `Plan: ${currentUser.plan ?? 'Free start'}`;
}

function teamSection() {
  const err = el('div', { class: 'error' });
  const run = async (fn) => { err.textContent = ''; try { await fn(); route(); } catch (x) { err.textContent = x.message; } };
  if (currentBusiness) {
    return [el('h2', {}, 'Team'),
      el('p', {}, el('strong', {}, currentBusiness.name), el('span', { class: 'muted' }, currentBusiness.role === 'admin' ? ' · you are a Team admin' : ' · you are a member')),
      el('div', {}, el('button', { class: 'danger-text', onclick: async () => {
        const ok = await confirmModal({ title: `Leave ${currentBusiness.name}?`, action: 'Leave team', danger: true,
          text: 'You keep your own courses and progress. The team no longer sees your progress and its assigned courses leave your list.' });
        if (!ok) return;
        try { await api('/business/leave', 'POST'); route(); } catch (x) { notice('You cannot leave yet', x.message); }
      } }, 'Leave team')), err];
  }
  const code = el('input', { type: 'text', placeholder: 'XXXX-XXXX', autocomplete: 'off', spellcheck: false });
  const name = el('input', { type: 'text', placeholder: 'Team name', maxLength: 60 });
  return [el('h2', {}, 'Team'), el('p', { class: 'muted' }, 'You are not in a team.'),
    el('form', { onsubmit: (ev) => { ev.preventDefault(); run(() => api('/business/join', 'POST', { code: code.value })); } },
      el('strong', {}, 'Join a team'), el('span', { class: 'muted' }, 'Ask your Team admin for the invite code.'),
      el('div', { class: 'pop-row' }, code, el('button', { class: 'primary', type: 'submit' }, 'Join'))),
    el('form', { onsubmit: (ev) => { ev.preventDefault(); if (name.value.trim()) run(() => api('/business', 'POST', { name: name.value })); } },
      el('strong', {}, 'Create a team'), el('span', { class: 'muted' }, 'See your team’s progress and assign courses.'),
      el('div', { class: 'pop-row' }, name, el('button', { type: 'submit' }, 'Create'))), err];
}

/* ---- Team page ---- */
function courseCell(a) {
  const text = a.status === 'in-progress' ? `${a.percent}%` : a.status === 'completed' ? '✓' : 'not started';
  return el('span', { class: 'cstatus ' + a.status }, text);
}

function miniProgress(pct) {
  const fill = el('div', { class: 'bar-fill' });
  fill.style.width = pct + '%';
  return el('div', { class: 'mini-progress' }, el('div', { class: 'bar' }, fill), el('strong', {}, pct + '%'));
}

async function copyCode(btn, code) {
  try { await navigator.clipboard.writeText(code); btn.textContent = 'Copied'; }
  catch { btn.textContent = 'Press Ctrl+C'; }
  setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
}

function assignDialog(allCourses, assigned, reload) {
  const picked = new Set(assigned.map((a) => a.courseId));
  // the team's own courses (and any assigned before)
  const courses = allCourses.filter((c) => !c.approval && (c.team?.id === currentBusiness.id || picked.has(c.id)));
  const err = el('div', { class: 'error' });
  const list = el('div', { class: 'pick-list' }, ...courses.map((c) => {
    const box = el('input', { type: 'checkbox', checked: picked.has(c.id), onchange: () => { box.checked ? picked.add(c.id) : picked.delete(c.id); } });
    const row = el('label', { class: 'pick-row' }, box, el('span', { class: 'pick-icon' }, c.icon), el('span', { class: 'pick-text' }, el('strong', {}, c.title, ' ', languageChip(c.language, true)), el('span', { class: 'muted' }, c.category || `${c.itemCount} lessons`)));
    row.dataset.language = c.language;
    return row;
  }));
  // only the courses in the chosen language are listed; ticks of hidden ones are kept
  const showLanguage = (lang) => { for (const row of list.children) row.hidden = lang !== 'all' && row.dataset.language !== lang; };
  const picker = languagePicker(currentUser.courseLanguage, showLanguage);
  showLanguage(currentUser.courseLanguage);
  const close = openModal(el('div', { class: 'assign' },
    el('h2', {}, 'Assign courses'), el('p', { class: 'muted' }, 'Members see these at the top of My courses.'), courses.length ? el('div', {}, picker, list) : el('p', { class: 'muted' }, 'Your team has no courses yet. A Team author creates them in the Course builder.'), err,
    el('div', { class: 'modal-actions' }, el('button', { onclick: () => close() }, 'Cancel'),
      el('button', { class: 'primary', onclick: async () => {
        try { await api('/business/assigned', 'PUT', { courseIds: [...picked] }); close(); reload(); } catch (x) { err.textContent = x.message; }
      } }, 'Save'))));
}

const TEAM_PERM_LABELS = [['teamLearner', 'Team learner'], ['teamAuthor', 'Team author'], ['teamAdmin', 'Team admin']];

// the team permissions as icons (same as Admin → Users): a Team Admin clicks one to give or take it away;
// a platform admin looking at the team only reads them
function permsCell(m, ctx, reload) {
  const perms = { ...m.perms };
  const save = async () => {
    try { await api(`/business/members/${m.userId}/perms`, 'POST', { perms }); reload(); }
    catch (x) { notice('That did not work', x.message); reload(); }
  };
  return el('div', { class: 'perm-icons' }, ...TEAM_PERM_LABELS.map(([k, label]) => {
    const [ic, hint] = PERM_ICONS[k];
    const on = !!perms[k];
    const tip = `${label}${on ? '' : ' (not granted)'}: ${hint}`;
    const node = ctx.admin ? el('span', {}) : el('button', { type: 'button', onclick: () => { perms[k] = !on; save(); } });
    node.className = `perm-icon${on ? ' on' : ''}${ctx.admin ? '' : ' toggle'}`;
    node.title = ctx.admin ? tip : `${tip} — click to ${on ? 'take it away' : 'give it'}`;
    node.setAttribute('aria-label', node.title);
    node.innerHTML = svgIcon(ic, 18);
    return node;
  }));
}

function memberRow(m, team, reload, ctx) {
  const actions = [];
  if (!ctx.admin && m.userId !== currentUser.id) {
    actions.push(['Remove from team', async () => {
      const ok = await confirmModal({ title: `Remove ${m.name}?`, action: 'Remove from team', danger: true,
        text: `${m.name} leaves ${currentBusiness.name}. Their account and progress stay theirs, you just stop seeing them.` });
      if (ok) { await api(`/business/members/${m.userId}/remove`, 'POST'); reload(); }
    }]);
  }
  const td = (label, ...kids) => { const c = el('td', {}, ...kids); c.dataset.label = label; return c; };
  // the courses: an icon with how many; a click opens a line per course under the member
  const details = el('tr', { class: 'member-courses', hidden: true },
    el('td', { colSpan: 7 + team.assigned.length }, el('div', { class: 'member-course-list' }, ...m.courses.map((c) => el('div', { class: 'member-course' },
      el('span', { class: 'mc-icon' }, c.icon),
      el('span', { class: 'lesson-cell mc-title' }, el('strong', { title: c.title }, c.title), el('span', { class: 'muted' }, c.lesson.replace(': ', ' — '))),
      el('span', { class: 'mc-stat' }, miniProgress(c.percent)),
      el('span', { class: 'mc-stat' }, el('span', { class: 'muted' }, 'Grade '), dash(c.averageGrade)),
      el('span', { class: 'mc-stat' }, el('span', { class: 'muted' }, 'On screen '), fmtTime(c.timeOnScreen)),
      el('span', { class: 'mc-stat' }, el('span', { class: 'muted' }, 'Credits '), fmtCredits(c.credits)),
      el('span', { class: 'mc-stat muted' }, when(c.lastActive)))))));
  const coursesBtn = m.courses.length
    ? el('button', { type: 'button', class: 'courses-toggle', title: `${m.courses.length} course${m.courses.length === 1 ? '' : 's'} — click to show them`,
      onclick: () => { details.hidden = !details.hidden; coursesBtn.classList.toggle('open', !details.hidden); } },
      icon('book', 18), el('span', { class: 'badge' }, String(m.courses.length)))
    : el('span', { class: 'muted' }, '—');
  const row = el('tr', {},
    td('', el('a', { class: 'member-link', href: `${ctx.href}/${m.userId}` },
      el('span', { class: 'member-name' }, el('strong', {}, m.name)),
      el('span', { class: 'muted member-email' }, m.email))),
    td('Courses', coursesBtn),
    td('Average grade', dash(m.averageGrade)),
    td('Last active', when(m.lastActive)),
    td('Credits used this month', String(m.creditsUsed)),
    ...team.assigned.map((a, i) => td(a.title, courseCell(m.assigned[i]))),
    td('Permissions', permsCell(m, ctx, reload)),
    td('', actions.length ? menu(actions) : ''));
  row.lastChild.classList.add('actions');
  return m.courses.length ? [row, details] : [row];
}

// companyId: a platform admin looking at that company (read-only, through /admin/companies); otherwise the caller's own company
async function showTeam(courses, userId, companyId) {
  if (!companyId && currentBusiness?.role !== 'admin') throw new Error('Only Team admins can open this page.');
  const ctx = companyId ? { admin: true, api: `/admin/companies/${companyId}`, href: `#/team/c/${companyId}` } : { api: '/business', href: '#/team' };
  return userId ? showMember(userId, ctx) : showTeamHome(courses, ctx);
}

async function showTeamHome(courses, ctx) {
  const reload = () => route();
  const team = await api(`${ctx.api}/team`);
  const toApprove = ctx.admin ? [] : await api('/business/course-approvals');
  const asks = ctx.admin ? [] : await api('/business/credit-requests');
  const b = ctx.admin ? team.company : currentBusiness;
  const s = team.summary;
  const copy = el('button', { onclick: () => copyCode(copy, b.inviteCode) }, 'Copy');
  const fresh = ctx.admin ? '' : el('button', { class: 'danger-text', onclick: async () => {
    const ok = await confirmModal({ title: 'Make a new invite code?', action: 'New invite code', danger: true,
      text: 'The current code stops working at once. People already in the team stay.' });
    if (ok) { await api('/business/invite/reset', 'POST'); reload(); }
  } }, 'New invite code');
  const invite = el('section', { class: 'panel invite' },
    el('div', {}, el('span', { class: 'stat-label' }, 'Invite code'), el('div', { class: 'invite-code' }, b.inviteCode)),
    el('p', { class: 'muted invite-hint' }, 'Share this code. New members enter it on the sign-in page or in the menu under their name.'),
    el('div', { class: 'invite-actions' }, copy, fresh));
  // the team's default course language: members who have not picked one see courses in it
  const language = el('select', { class: 'lang-select', disabled: ctx.admin, onchange: async () => {
    try { await api('/business/language', 'POST', { language: language.value }); } catch (x) { notice('That did not work', x.message); reload(); }
  } }, ...COURSE_LANGUAGES.map(([code, name]) => el('option', { value: code }, name)));
  language.setAttribute('aria-label', 'Course language');
  language.value = b.language ?? 'en';
  const languagePanel = el('section', { class: 'panel course-language' }, el('h2', {}, 'Course language'),
    el('p', { class: 'muted' }, 'The language of the courses new members see in All courses. Each member can change theirs.'), language);
  const tiles = el('div', { class: 'stats' },
    statTile('Members', String(s.members)), statTile('Active this week', String(s.activeThisWeek)),
    statTile('Average progress', s.averageProgress === null ? '—' : s.averageProgress + '%', 'members with a course'),
    statTile('Average grade', s.averageGrade === null ? '—' : String(s.averageGrade), 'latest assessments'),
    statTile('Team credits', fmtCredits(team.credits.balance), ctx.admin ? 'in the team wallet' : el('a', { href: '#/credits' }, 'Add credits')));
  const assigned = el('section', { class: 'panel' },
    el('div', { class: 'panel-head' }, el('h2', {}, 'Assigned courses'), !ctx.admin && el('button', { onclick: () => assignDialog(courses, team.assigned, reload) }, team.assigned.length ? 'Change' : 'Assign courses')),
    team.assigned.length
      ? el('div', { class: 'chips assigned-chips' }, ...team.assigned.map((a) => chip(a.title)))
      : el('p', { class: 'muted' }, 'Nothing assigned yet. Members will see assigned courses at the top of My courses.'));
  const approve = toApprove.length ? el('section', { class: 'panel table-panel' }, el('div', { class: 'panel-head' }, el('h2', {}, 'Courses to approve')), approvalsTable(toApprove, reload)) : '';
  const asked = asks.length ? el('section', { class: 'panel table-panel' }, el('div', { class: 'panel-head' }, el('h2', {}, 'Credit requests from members')),
    el('p', { class: 'muted panel-note' }, 'The platform admin approves them. You can decline one here.'),
    adminTable(['Member', 'Asked for', 'Note', 'Asked', ''], asks.map((r) => el('tr', {},
      adminCell('', el('strong', {}, r.by)), adminCell('Asked for', `${r.credits.toLocaleString('en')} credits (${usd(r.price)})`), adminCell('Note', r.note ?? '—'), adminCell('Asked', when(r.at)),
      adminCell('', el('button', { class: 'danger-text', onclick: async () => { try { await api(`/business/credit-requests/${r.id}/decline`, 'POST'); reload(); } catch (x) { notice('That did not work', x.message); } } }, 'Decline')))))) : '';
  const heads = ['Member', 'Courses', 'Average grade', 'Last active', 'Credits used this month', ...team.assigned.map((a) => a.title), 'Permissions', ''];
  const table = el('table', { class: 'team-table' },
    el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', {}, h)))),
    el('tbody', {}, ...team.members.flatMap((m) => memberRow(m, team, reload, ctx))));
  return [ctx.admin && el('a', { class: 'back-link', href: '#/teams' }, '← Teams'), header(b.name, ctx.admin ? 'This team’s progress.' : 'Your team’s progress.'), invite, languagePanel, tiles, approve, asked, assigned,
    el('section', { class: 'panel table-panel' }, el('div', { class: 'panel-head' }, el('h2', {}, 'Members')), el('div', { class: 'table-scroll' }, table))];
}

/* ---- one member, read-only ---- */
function memberRun(r) {
  const gates = r.gates.length
    ? el('ul', { class: 'gate-list' }, ...r.gates.map((g) => el('li', {}, el('span', {}, '✓ ', g.title.replace(': ', ' — ')), el('strong', {}, String(g.score)))))
    : el('p', { class: 'muted' }, 'No assessments passed yet.');
  const recaps = r.recaps.length
    ? el('div', { class: 'recap-list' }, ...r.recaps.map((x) => el('div', { class: 'recap' }, el('strong', {}, x.title.replace(': ', ' — ')), el('p', {}, x.text))))
    : el('p', { class: 'muted' }, 'No recaps yet.');
  const node = el('article', { class: 'dash-card member-run' },
    el('header', { class: 'dash-head' },
      el('div', { class: 'dash-icon' }, r.icon),
      el('div', { class: 'dash-title' }, el('h2', {}, r.title, r.runCount > 1 && el('span', { class: 'run-label' }, `Take ${r.runNumber}`)),
        el('div', { class: 'chips' }, chip(`Pass mark ${r.passMark}`), chip(`On screen ${fmtTime(r.timeOnScreen)}`), chip(`Active ${when(r.lastActive)}`))),
      ring(r.percent, r.color)),
    el('section', {}, el('h3', {}, 'Progress'), progressBar(r.passed, r.gated),
      el('p', { class: 'where-at' }, el('strong', {}, r.completed ? 'Completed' : (r.position.title ?? '').replace(': ', ' — ')),
        r.position.moduleTitle && !r.completed && el('span', { class: 'muted' }, ` · ${r.position.moduleTitle}`))),
    el('section', {}, el('h3', {}, 'Assessments passed'), gates),
    el('section', {}, el('h3', {}, 'Recaps'), recaps));
  node.style.setProperty('--course', r.color);
  return node;
}

// the member's study time: totals, per-course totals and every period across their live runs
function memberStudy(d) {
  const byCourse = new Map();
  for (const r of d.runs) byCourse.set(r.courseId, { icon: r.icon, title: r.title, sec: (byCourse.get(r.courseId)?.sec ?? 0) + r.timeOnScreen });
  const all = d.runs.reduce((a, r) => a + r.timeOnScreen, 0);
  return el('section', { class: 'panel member-study' },
    el('div', { class: 'panel-head' }, el('h2', {}, 'Study time')),
    studyTotalsRow(d.studyTime.periods, all),
    el('div', { class: 'st-courses' }, ...[...byCourse.values()].map((c) => el('span', { class: 'st-course' }, `${c.icon} ${c.title} · `, el('strong', {}, studyDur(c.sec))))),
    studyList(d.studyTime.periods));
}

async function showMember(userId, ctx) {
  const d = await api(`${ctx.api}/members/${userId}`);
  const m = d.member;
  return [el('a', { class: 'back-link', href: ctx.href }, ctx.admin ? `← ${d.company.name}` : '← My Team'),
    el('header', { class: 'page-head member-head' }, el('div', { class: 'user-avatar big' }, m.name.trim().charAt(0).toUpperCase()),
      el('div', {}, el('h1', {}, m.name), el('p', { class: 'muted' }, `${m.email} · ${m.role === 'admin' ? 'Team admin' : 'Member'} · joined ${new Date(m.joinedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`))),
    d.runs.length && memberStudy(d),
    d.runs.length ? el('div', { class: 'dash-list' }, ...d.runs.map(memberRun)) : empty('course', 'No courses started', `${m.name} has not started a course yet.`)];
}
