/* ---------- platform admin: the Admin page (Users, Credit requests and Settings tabs) and the Teams page ---------- */
const ADMIN_TAB_KEY = 'ai-tutor.admin-tab';

// small modal with one text field: rename a user or a company
function renameModal(title, current, save) {
  const input = el('input', { type: 'text', value: current, maxLength: 60 });
  const err = el('div', { class: 'error' });
  const close = openModal(el('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    if (!input.value.trim()) return;
    try { await save(input.value.trim()); close(); } catch (x) { err.textContent = x.message; }
  } },
    el('h2', {}, title), el('label', {}, 'Name', input), err,
    el('div', { class: 'modal-actions' }, el('button', { type: 'button', onclick: () => close() }, 'Cancel'), el('button', { class: 'primary', type: 'submit' }, 'Save'))));
}

// runs an admin action, then redraws the page; the signed-in user is reloaded because they may have changed their own permissions
async function adminDo(fn) {
  try { await fn(); currentUser = await api('/session'); route(); } catch (x) { notice('That did not work', x.message); }
}

// "420", "—" for admins (they are not charged); the exact number with its decimals
const creditsText = (n) => (n === null ? '—' : String(n));

// the admin gives any number of credits to a user or a team (kind "gift")
function giftModal(title, target) {
  const input = el('input', { type: 'number', min: 1, step: 'any', placeholder: 'Credits', required: true });
  const err = el('div', { class: 'error' });
  const close = openModal(el('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    if (input.value === '') return;
    try { await api('/admin/gift', 'POST', { ...target, credits: Number(input.value) }); close(); route(); } catch (x) { err.textContent = x.message; }
  } },
    el('h2', {}, title), el('label', {}, 'Credits to add', input), err,
    el('div', { class: 'modal-actions' }, el('button', { type: 'button', onclick: () => close() }, 'Cancel'), el('button', { class: 'primary', type: 'submit' }, 'Add credits'))));
  input.focus();
}

// both numbers, empty meaning no limit: the same two the Users table shows
function limitsModal(u) {
  const author = u.perms.teamAuthor;
  const field = (value) => el('input', { type: 'number', min: 0, step: 1, value: value ?? '', placeholder: 'No limit' });
  const take = field(u.courseLimit), create = field(u.createLimit);
  const err = el('div', { class: 'error' });
  const num = (input) => (input.value === '' ? null : Number(input.value));
  const save = async (courseLimit, createLimit) => { try { await api(`/admin/users/${u.id}/limits`, 'POST', { courseLimit, createLimit }); close(); route(); } catch (x) { err.textContent = x.message; } };
  const close = openModal(el('form', { onsubmit: (ev) => { ev.preventDefault(); save(num(take), author ? num(create) : null); } },
    el('h2', {}, `Course limits: ${u.name}`),
    el('label', {}, 'Courses they can take', take),
    author && el('label', {}, 'Courses they can create', create),
    el('p', { class: 'muted' }, 'Saving sets these numbers for this user only; empty fields use the default from Settings.'), err,
    el('div', { class: 'modal-actions' }, el('button', { type: 'button', onclick: () => save(null, null) }, 'Use default'),
      el('button', { type: 'button', onclick: () => close() }, 'Cancel'), el('button', { class: 'primary', type: 'submit' }, 'Save'))));
}

// "3 courses", "3 courses · 1 to create", "—" without limits
function limitsText(u) {
  const parts = [];
  if (u.courseLimit !== null && !u.admin) parts.push(`take ${u.courseLimit}`);
  if (u.createLimit !== null && u.perms.teamAuthor && !u.admin) parts.push(`create ${u.createLimit}`);
  return parts.join(' · ') || '—';
}

const adminCell = (label, ...kids) => { const c = el('td', {}, ...kids); c.dataset.label = label; return c; };
const adminTable = (heads, rows) => el('div', { class: 'table-scroll' }, el('table', { class: 'team-table' },
  el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', {}, h)))), el('tbody', {}, ...rows)));

const PERM_LABELS = [['learner', 'Learner'], ['teamLearner', 'Team learner'], ['teamAuthor', 'Team author'], ['teamAdmin', 'Team admin']];

// the user's permissions as a row of icons, granted ones lit, with a tooltip each; Admin stands alone
const PERM_ICONS = { learner: ['book', 'can take the public courses'], teamLearner: ['course', 'can take the team’s courses'],
  teamAuthor: ['practice', 'can create courses for the team'], teamAdmin: ['profile', 'can manage the team and see everyone’s progress'] };
function permChips(u) {
  const one = (ic, label, hint, on) => {
    const i = icon(ic, 18);
    i.className = `perm-icon${on ? ' on' : ''}`;
    i.title = `${label}${on ? '' : ' (not granted)'}: ${hint}`;
    i.setAttribute('aria-label', i.title);
    return i;
  };
  if (u.admin) return el('div', { class: 'perm-icons' }, one('shield', 'Admin', 'can do everything on the platform', true));
  return el('div', { class: 'perm-icons' }, ...PERM_LABELS.map(([k, label]) => one(PERM_ICONS[k][0], label, PERM_ICONS[k][1], !!u.perms[k])));
}

// checkboxes for every permission; Admin overrides the rest, and the team ones need a team
function permsModal(u) {
  const boxes = {};
  const err = el('div', { class: 'error' });
  const admin = el('input', { type: 'checkbox', checked: !!u.admin });
  const row = (key, label, hint) => {
    boxes[key] = el('input', { type: 'checkbox', checked: !!u.perms[key] });
    return el('label', { class: 'perm-row' }, boxes[key], el('span', {}, el('strong', {}, label), el('span', { class: 'muted' }, hint)));
  };
  const rows = [row('learner', 'Learner', 'Can take all public courses.'),
    row('teamLearner', 'Team learner', 'Can take the courses of their team.'),
    row('teamAuthor', 'Team author', 'Can create courses for their team and manage their own.'),
    row('teamAdmin', 'Team admin', 'Can manage the team and see every member’s progress.')];
  const sync = () => {
    for (const [k] of PERM_LABELS) boxes[k].disabled = admin.checked || (k !== 'learner' && !u.company);
  };
  admin.addEventListener('change', sync);
  sync();
  const save = async () => {
    const perms = Object.fromEntries(PERM_LABELS.map(([k]) => [k, boxes[k].checked]));
    try { await api(`/admin/users/${u.id}/perms`, 'POST', { perms, admin: admin.checked }); close(); route(); } catch (x) { err.textContent = x.message; }
  };
  const close = openModal(el('form', { class: 'perm-modal', onsubmit: (ev) => { ev.preventDefault(); save(); } },
    el('h2', {}, `Permissions: ${u.name}`), ...rows,
    !u.company && el('p', { class: 'muted' }, 'Team permissions need a team. This user is not in one yet.'),
    el('label', { class: 'perm-row perm-admin' }, admin, el('span', {}, el('strong', {}, 'Admin'), el('span', { class: 'muted' }, 'Can do everything on the whole platform. Replaces the other permissions.'))), err,
    el('div', { class: 'modal-actions' }, el('button', { type: 'button', onclick: () => close() }, 'Cancel'), el('button', { class: 'primary', type: 'submit' }, 'Save'))));
}

function userRow(u) {
  const self = u.id === currentUser.id;
  const actions = [['Permissions…', () => permsModal(u)],
    ['Rename', () => renameModal('Rename user', u.name, (name) => api(`/admin/users/${u.id}/rename`, 'POST', { name }).then(() => route()))],
    ];
  actions.push(['Gift credits', () => giftModal(`Gift credits: ${u.name}`, { userId: u.id })]);
  if (!u.admin) actions.push(['Course limits', () => limitsModal(u)]);
  if (!self && !u.admin) actions.push(u.blocked ? ['Unblock', () => adminDo(() => api(`/admin/users/${u.id}/block`, 'POST', { on: false }))] : ['Block', async () => {
    const ok = await confirmModal({ title: `Block ${u.name}?`, action: 'Block', danger: true,
      text: 'They cannot open the app until you unblock them. Their courses and progress stay.' });
    if (ok) adminDo(() => api(`/admin/users/${u.id}/block`, 'POST', { on: true }));
  }]);
  if (!self) actions.push(['Delete user', async () => {
    const ok = await confirmModal({ title: `Delete ${u.name}?`, action: 'Delete user', danger: true,
      text: `${u.name}’s account and all their course progress are removed. The courses they created pass to you.${u.company ? ` They leave ${u.company}.` : ''} This cannot be undone.` });
    if (ok) adminDo(() => api(`/admin/users/${u.id}`, 'DELETE'));
  }]);
  const row = el('tr', {},
    adminCell('', el('span', { class: 'member-link' },
      el('span', { class: 'member-name' }, el('strong', {}, u.name), u.blocked && chip('Blocked', 'role')),
      el('span', { class: 'muted member-email' }, u.email))),
    adminCell('Permissions', permChips(u)),
    adminCell('Team', u.company ?? '—'), adminCell('Courses created', String(u.coursesCreated)), adminCell('Courses started', String(u.runs)), adminCell('Credits', creditsText(u.credits)), adminCell('Course limits', limitsText(u)),
    adminCell('Last active', when(u.lastActive)), adminCell('', menu(actions)));
  row.lastChild.classList.add('actions');
  return row;
}

function companyRow(c) {
  const actions = [['Gift credits', () => giftModal(`Gift credits: ${c.name}`, { teamId: c.id })],
    ['Rename', () => renameModal('Rename team', c.name, (name) => api(`/admin/companies/${c.id}/rename`, 'POST', { name }).then(() => route()))],
    ['Delete team', async () => {
      const ok = await confirmModal({ title: `Delete ${c.name}?`, action: 'Delete team', danger: true,
        text: `The team, its invite code and its assigned courses are removed. Its ${c.members} member${c.members === 1 ? '' : 's'} stay as users with their courses and progress.` });
      if (ok) adminDo(() => api(`/admin/companies/${c.id}`, 'DELETE'));
    }]];
  const row = el('tr', {},
    adminCell('', el('a', { class: 'member-link', href: `#/team/c/${c.id}` }, el('strong', {}, c.name))),
    adminCell('Members', String(c.members)), adminCell('Main users', c.admins.join(', ') || '—'),
    adminCell('Credits', creditsText(c.credits)), adminCell('Invite code', el('code', {}, c.inviteCode)),
    adminCell('Created', new Date(c.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })), adminCell('', menu(actions)));
  row.lastChild.classList.add('actions');
  return row;
}

const dateText = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// one "label: value" line of the AI panel
const scanLine = (label, value) => el('div', { class: 'scan-line' }, el('span', { class: 'muted' }, label), el('strong', {}, value));

// "AI on this computer": the CLI, the login and the models that answered the last probe; Re-scan tries each model once
function scanPanel(scan) {
  const body = el('section', { class: 'panel scan-panel' });
  const draw = (s) => {
    const a = s.auth;
    const lines = [scanLine('Claude CLI', s.installed ? `installed, ${s.version}` : 'not installed'),
      scanLine('Logged in', !a ? 'unknown' : a.loggedIn ? `yes${a.email ? ` (${a.email})` : ''}` : 'no')];
    if (a?.loggedIn) lines.push(scanLine('Plan', a.plan ?? '—'), scanLine('Login expires', a.loginExpiresAt ? dateText(a.loginExpiresAt) : '—'));
    const models = s.models ? el('div', { class: 'chips' }, ...Object.entries(s.models).map(([m, ok]) => chip(`${m} ${ok ? '✓' : '✗'}`, ok ? 'good' : 'bad')))
      : el('strong', {}, 'not scanned yet');
    lines.push(el('div', { class: 'scan-line' }, el('span', { class: 'muted' }, 'Models that work'), models));
    const warn = !s.installed ? 'The Claude CLI is not installed on this computer.'
      : a && !a.loggedIn ? 'Claude is not logged in on this computer: run `claude login` in a terminal.' : '';
    const again = el('button', { type: 'button', onclick: async () => {
      again.disabled = true; again.textContent = 'Checking…';
      try { draw(await api('/admin/scan', 'POST')); } catch (x) { again.disabled = false; again.textContent = 'Check again'; notice('That did not work', x.message); }
    } }, 'Check again');
    body.replaceChildren(el('h2', {}, 'AI on this computer'), warn && el('p', { class: 'error scan-warn' }, warn), ...lines,
      el('div', { class: 'modal-actions' }, el('span', { class: 'muted' }, s.modelsAt ? `Models last checked ${dateText(s.modelsAt)}` : ''), again));
  };
  draw(scan);
  return body;
}

// the models, what each costs us, the margin, the free starts, the alert and the plans, chosen once for everyone;
// the pickers offer the models the last scan found working
function settingsForm(s, scan) {
  const err = el('div', { class: 'error' });
  const pick = (value) => el('select', {}, ...[...new Set([...scan.available, value])].map((m) => el('option', { value: m, selected: m === value }, scan.available.includes(m) ? m : `${m} (not available)`)));
  const tutor = pick(s.tutorModel), grading = pick(s.gradingModel), builder = pick(s.builderModel);
  const limit = (value) => el('input', { type: 'number', min: 0, step: 1, value: value ?? '', placeholder: 'No limit' });
  const learnerLimit = limit(s.learnerCourseLimit), createLimit = limit(s.authorCreateLimit);
  const num = (input) => (input.value === '' ? null : Number(input.value));
  const field = (value, attrs = {}) => el('input', { type: 'number', min: 0, step: 'any', value: value ?? '', ...attrs });

  // rates per model: new input, cached input, output (USD per 1M tokens); empty = not filled in
  const MODEL_NAMES = Object.keys(s.rates);
  const rate = Object.fromEntries(MODEL_NAMES.map((m) => [m, Object.fromEntries(['input', 'cached', 'output'].map((k) => [k, field(s.rates[m][k], { placeholder: 'USD' })]))]));
  const warn = el('p', { class: 'warn-line' });
  const showWarn = () => {
    const empty = [...new Set([tutor.value, grading.value, builder.value])].filter((m) => rate[m] && Object.values(rate[m]).some((i) => i.value === ''));
    warn.hidden = !empty.length;
    warn.textContent = `Rates are missing for ${empty.join(', ')}, which ${empty.length === 1 ? 'is' : 'are'} in use. Until they are filled in, those AI turns cost nothing.`;
  };
  for (const i of [tutor, grading, builder, ...MODEL_NAMES.flatMap((m) => Object.values(rate[m]))]) i.addEventListener('input', showWarn);
  showWarn();
  const ratesGrid = el('div', { class: 'rates-grid' },
    el('span', {}), ...['New input', 'Cached input', 'Output'].map((h) => el('span', { class: 'stat-label' }, h)),
    ...MODEL_NAMES.flatMap((m) => [el('strong', {}, m), rate[m].input, rate[m].cached, rate[m].output]));

  const margin = field(s.margin, { min: 0.01 }), freeUser = field(s.freeStartUser), freeTeam = field(s.freeStartTeam), alert = field(s.alertPercent, { max: 100 });
  const freeHint = el('p', { class: 'muted' });
  const showFree = () => { freeHint.textContent = `A new user starts with ${Math.round(Number(freeUser.value) * Number(margin.value) * 100 * 100) / 100} credits, a new team with ${Math.round(Number(freeTeam.value) * Number(margin.value) * 100 * 100) / 100}.`; };
  for (const i of [freeUser, freeTeam, margin]) i.addEventListener('input', showFree);
  showFree();

  // plans: name, credits, price label; the id stays with an existing plan
  const planRows = [];
  const addPlan = (p) => {
    const row = { id: p.id, name: el('input', { type: 'text', value: p.name, maxLength: 40, placeholder: 'Name' }), credits: field(p.credits, { min: 1, placeholder: 'Credits' }),
      price: el('input', { type: 'text', value: p.price, maxLength: 20, placeholder: 'Price, e.g. $5' }) };
    row.node = el('div', { class: 'plan-row' }, row.name, row.credits, row.price,
      el('button', { type: 'button', onclick: () => { planRows.splice(planRows.indexOf(row), 1); row.node.remove(); } }, 'Remove'));
    planRows.push(row);
    planList.append(row.node);
  };
  const planList = el('div', { class: 'plan-list' });
  s.plans.forEach(addPlan);

  const saved = el('span', { class: 'muted' });
  return el('form', { class: 'bld-form', onsubmit: async (ev) => {
    ev.preventDefault(); err.textContent = ''; saved.textContent = '';
    try {
      await api('/admin/settings', 'PUT', { tutorModel: tutor.value, gradingModel: grading.value, builderModel: builder.value,
        learnerCourseLimit: num(learnerLimit), authorCreateLimit: num(createLimit),
        rates: Object.fromEntries(MODEL_NAMES.map((m) => [m, Object.fromEntries(['input', 'cached', 'output'].map((k) => [k, num(rate[m][k])]))])),
        margin: Number(margin.value), freeStartUser: Number(freeUser.value), freeStartTeam: Number(freeTeam.value), alertPercent: Number(alert.value),
        plans: planRows.map((r) => ({ id: r.id, name: r.name.value, credits: Number(r.credits.value), price: r.price.value })) });
      saved.textContent = 'Saved.';
    } catch (x) { err.textContent = x.message; }
  } },
    el('label', {}, 'Tutor model', tutor), el('p', { class: 'muted' }, 'Tutor: explanations, hints, questions'),
    el('label', {}, 'Grading model', grading), el('p', { class: 'muted' }, 'Grading: checking open answers and exams'),
    el('label', {}, 'Course builder model', builder), el('p', { class: 'muted' }, 'Course builder: creating and improving courses'),
    el('h2', { class: 'settings-sub' }, 'Credits'),
    el('p', { class: 'muted' }, 'What each model costs us, in USD per 1M tokens. 1 credit = 1 cent of the user’s price: cost × margin × 100.'), ratesGrid, warn,
    el('label', {}, 'Margin (times our cost)', margin),
    el('label', {}, 'Free start for a new user (AI cost, USD)', freeUser), el('label', {}, 'Free start for a new team (USD)', freeTeam), freeHint,
    el('label', {}, 'Warn when credits fall below (% of the last top-up)', alert),
    el('h2', { class: 'settings-sub' }, 'Plans'), el('p', { class: 'muted' }, 'What users and Team admins can ask for on Add credits.'),
    planList, el('div', {}, el('button', { type: 'button', onclick: () => addPlan({ id: '', name: '', credits: 1000, price: '' }) }, '+ Add plan')),
    el('h2', { class: 'settings-sub' }, 'Course limits'),
    el('label', {}, 'Courses a learner can take', learnerLimit), el('p', { class: 'muted' }, 'Public and team courses both count, a user’s own never do. Empty means no limit, 0 means none.'),
    el('label', {}, 'Courses a team author can create', createLimit), err,
    el('div', { class: 'modal-actions' }, saved, el('button', { class: 'primary', type: 'submit' }, 'Save')));
}

// pending requests with Approve / Decline, then the latest handled ones
function requestsPanel(list) {
  const act = (r, what) => adminDo(() => api(`/admin/credit-requests/${r.id}/${what}`, 'POST'));
  const row = (r) => el('tr', {},
    adminCell('', el('span', { class: 'member-link' }, el('span', { class: 'member-name' }, el('strong', {}, r.wallet.name), chip(r.wallet.kind === 'team' ? 'Team' : 'User', 'role')),
      r.wallet.kind === 'team' && el('span', { class: 'muted member-email' }, `asked by ${r.by}`))),
    adminCell('Plan', `${r.plan.name} · ${r.plan.credits.toLocaleString('en')} credits · ${r.plan.price}`), adminCell('Asked', when(r.at)),
    adminCell('Status', r.status === 'pending' ? 'Waiting' : r.status === 'approved' ? 'Approved' : 'Declined'),
    adminCell('', r.status === 'pending' ? el('div', { class: 'req-actions' }, el('button', { class: 'primary', onclick: () => act(r, 'approve') }, 'Approve'), el('button', { onclick: () => act(r, 'decline') }, 'Decline')) : ''));
  return list.length ? adminTable(['Who', 'Plan', 'Asked', 'Status', ''], list.map(row))
    : el('p', { class: 'muted admin-empty' }, 'No credit requests yet. They appear here when a user or Team admin picks a plan.');
}

async function showAdmin() {
  const [users, settings, scan, requests, approvals] = await Promise.all([api('/admin/users'), api('/admin/settings'), api('/admin/scan'), api('/admin/credit-requests'), api('/admin/course-approvals')]);
  const waiting = requests.filter((r) => r.status === 'pending').length;
  let tab = 'users';
  try { tab = ['settings', 'requests', 'approvals'].includes(localStorage.getItem(ADMIN_TAB_KEY)) ? localStorage.getItem(ADMIN_TAB_KEY) : 'users'; } catch { /* no storage */ }
  const body = el('section', { class: 'panel table-panel' });
  const tabs = el('div', { class: 'cat-filter admin-tabs' });
  const draw = () => {
    for (const b of tabs.children) b.classList.toggle('active', b.dataset.value === tab);
    body.replaceChildren(tab === 'users'
      ? adminTable(['User', 'Permissions', 'Team', 'Courses created', 'Courses started', 'Credits', 'Course limits', 'Last active', ''], users.map(userRow))
      : tab === 'requests' ? requestsPanel(requests)
      : tab === 'approvals' ? (approvals.length ? approvalsTable(approvals, () => route()) : el('p', { class: 'muted admin-empty' }, 'No courses are waiting. A new course from an author who is not an Admin appears here.'))
      : el('div', { class: 'settings-tab' }, scanPanel(scan), settingsForm(settings, scan)));
  };
  for (const [key, label] of [['users', `Users (${users.length})`], ['requests', `Credit requests${waiting ? ` (${waiting})` : ''}`], ['approvals', `Course approvals${approvals.length ? ` (${approvals.length})` : ''}`], ['settings', 'Settings']]) {
    const b = el('button', { class: 'cat-chip', onclick: () => {
      tab = key;
      try { localStorage.setItem(ADMIN_TAB_KEY, key); } catch { /* no storage */ }
      draw();
    } }, label);
    b.dataset.value = key;
    tabs.append(b);
  }
  draw();
  return [header('Admin', 'Everyone on this platform, credits and the AI settings.'), tabs, body];
}

// every team (company) on the platform; a team's main user sees all its members' progress on My Team
async function showTeams() {
  const [teams, users] = await Promise.all([api('/admin/companies'), api('/admin/users')]);
  const add = el('button', { class: 'primary', onclick: () => newTeamModal(users) }, '+ New team');
  return [el('header', { class: 'page-head teams-head' },
    el('div', {}, el('h1', {}, 'Teams'), el('p', { class: 'muted' }, 'A team’s main user sees every member’s progress on My Team. Members join with the invite code.')), add),
    el('section', { class: 'panel table-panel' }, teams.length
      ? adminTable(['Team', 'Members', 'Main users', 'Credits', 'Invite code', 'Created', ''], teams.map(companyRow))
      : el('p', { class: 'muted admin-empty' }, 'No teams yet. Create the first one.'))];
}

// name + main user; only users who are not in a team yet can be chosen
function newTeamModal(users) {
  const free = users.filter((u) => !u.company);
  const name = el('input', { type: 'text', maxLength: 60, placeholder: 'Team name', required: true });
  const main = el('select', { required: true }, el('option', { value: '' }, free.length ? 'Choose a user…' : 'Everyone is already in a team'),
    ...free.map((u) => el('option', { value: u.id }, `${u.name} — ${u.email}`)));
  const err = el('div', { class: 'error' });
  const close = openModal(el('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    if (!name.value.trim() || !main.value) return;
    try { await api('/admin/companies', 'POST', { name: name.value.trim(), adminId: main.value }); close(); route(); } catch (x) { err.textContent = x.message; }
  } },
    el('h2', {}, 'New team'),
    el('label', {}, 'Team name', name),
    el('label', {}, 'Main user', main),
    el('p', { class: 'muted' }, 'The main user becomes Team admin, Team learner and Team author: they manage the team and see everyone’s progress. Share the invite code with the others.'),
    err, el('div', { class: 'modal-actions' }, el('button', { type: 'button', onclick: () => close() }, 'Cancel'), el('button', { class: 'primary', type: 'submit' }, 'Create team'))));
  name.focus();
}
