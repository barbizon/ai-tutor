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

// Settings as cards, each with its own Save (the server takes partial bodies): Models, Pricing, Plans, Course limits and
// the collapsed Advanced: AI prices. The pickers offer the models the last scan found working. The examples under Pricing read the
// live inputs of the other cards, saved or not.
// the usage averages come from the server (s.averages), the same ones the plan estimates use
const RATE_KEYS = ['input', 'written', 'cached', 'output'];
const RATE_LABELS = { input: 'Input', written: 'Input kept in cache', cached: 'Input read from cache', output: 'Output' };

// a labelled input with a fixed "$" in front or "%" behind it
const unitInput = (input, unit, side = 'pre') => el('span', { class: 'unit-input' }, side === 'pre' && el('span', { class: 'sym' }, unit), input, side === 'post' && el('span', { class: 'sym' }, unit));
const numField = (value, attrs = {}) => el('input', { type: 'number', min: 0, step: 'any', value: value ?? '', ...attrs });
const dollars = (n) => (n < 0.095 ? `$${n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}` : `$${n.toFixed(2)}`);
const creditsNum = (n) => (Math.round(n * 100) / 100).toLocaleString('en');

// one card: a title, its fields, its own error line and Save button; collect() returns the body to PUT
function settingsCard(title, intro, fields, collect, cls = '') {
  const err = el('div', { class: 'error' }), saved = el('span', { class: 'muted' });
  const form = el('form', { class: `panel settings-card bld-form ${cls}`, onsubmit: async (ev) => {
    ev.preventDefault(); err.textContent = ''; saved.textContent = '';
    try { await api('/admin/settings', 'PUT', collect()); saved.textContent = 'Saved.'; } catch (x) { err.textContent = x.message; }
  } }, title && el('h2', {}, title), intro && el('p', { class: 'muted' }, intro), ...fields, err,
  el('div', { class: 'modal-actions' }, saved, el('button', { class: 'primary', type: 'submit' }, 'Save')));
  return form;
}

function settingsCards(s, scan) {
  const num = (input) => (input.value === '' ? null : Number(input.value));
  const pick = (value) => el('select', {}, ...[...new Set([...scan.available, value])].map((m) => el('option', { value: m, selected: m === value }, scan.available.includes(m) ? m : `${m} (not available)`)));
  const tutor = pick(s.tutorModel), grading = pick(s.gradingModel), builder = pick(s.builderModel);
  const modelsCard = settingsCard('Models', 'Which model runs each kind of AI turn.', [
    el('label', {}, 'Tutor model', tutor), el('p', { class: 'muted' }, 'Tutor: explanations, hints, questions'),
    el('label', {}, 'Grading model', grading), el('p', { class: 'muted' }, 'Grading: checking open answers and exams'),
    el('label', {}, 'Course builder model', builder), el('p', { class: 'muted' }, 'Course builder: creating and improving courses')],
  () => ({ tutorModel: tutor.value, gradingModel: grading.value, builderModel: builder.value }));

  // prices per model: four rates, USD per 1M tokens
  const MODEL_NAMES = Object.keys(s.rates);
  const rate = Object.fromEntries(MODEL_NAMES.map((m) => [m, Object.fromEntries(RATE_KEYS.map((k) => [k, numField(s.rates[m][k], { step: 0.001 })]))]));
  const ratesGrid = el('div', { class: 'rates-grid' },
    el('span', {}), ...RATE_KEYS.map((k) => el('span', { class: 'stat-label' }, RATE_LABELS[k])),
    ...MODEL_NAMES.flatMap((m) => [el('strong', {}, m), ...RATE_KEYS.map((k) => unitInput(rate[m][k], '$'))]));
  const reset = el('button', { type: 'button', onclick: () => {
    for (const m of MODEL_NAMES) for (const k of RATE_KEYS) rate[m][k].value = s.listRates[m][k];
    showExamples();
  } }, 'Reset to list prices');
  const advanced = settingsCard('', '', [
    el('p', {}, 'What Anthropic charges you for the AI, in US dollars ', el('strong', {}, 'per 1 million tokens'), ' (a token is about ¾ of a word).'),
    el('p', { class: 'muted' }, 'Filled with Anthropic’s list prices for Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5 (Claude API pricing, checked 28 Nov 2026). The Claude CLI on this computer runs these three models. Change a price only if yours is different.'),
    el('ul', { class: 'muted rate-help' },
      el('li', {}, el('strong', {}, 'Input'), ': text sent to the AI.'),
      el('li', {}, el('strong', {}, 'Input kept in cache'), ': text the AI keeps in its 1-hour memory so the next message can reuse it; 2× the input price.'),
      el('li', {}, el('strong', {}, 'Input read from cache'), ': that same text reused on later messages; 0.1× the input price.'),
      el('li', {}, el('strong', {}, 'Output'), ': text the AI writes back.')),
    el('div', { class: 'stat-label' }, 'US dollars per 1 million tokens'), ratesGrid, el('div', {}, reset)],
  () => ({ rates: Object.fromEntries(MODEL_NAMES.map((m) => [m, Object.fromEntries(RATE_KEYS.map((k) => [k, num(rate[m][k])]))])) }), 'in-details');
  const details = el('details', { class: 'panel settings-adv' }, el('summary', {}, 'Advanced: what the AI costs you (per 1M tokens)'), advanced);

  // pricing
  const markup = numField(s.markupPercent, { step: 1 }), freeUser = numField(s.freeStartUser, { step: 0.01 }), freeTeam = numField(s.freeStartTeam, { step: 0.01 }), alert = numField(s.alertPercent, { max: 100, step: 1 });
  const freeUserHint = el('p', { class: 'muted' }), freeTeamHint = el('p', { class: 'muted' });
  const examples = el('div', { class: 'examples' });
  const factor = () => 1 + Number(markup.value) / 100;
  const r = (model, k) => Number(rate[model]?.[k].value) || 0;
  const ourCost = (model, t) => ((t.input ?? 0) * r(model, 'input') + (t.written ?? 0) * r(model, 'written') + (t.cached ?? 0) * r(model, 'cached') + (t.output ?? 0) * r(model, 'output')) / 1e6;
  const creditsOf = (model, t) => ourCost(model, t) * factor() * 100;
  const free = (input, hint) => { const c = Number(input.value) * 100; hint.textContent = `= ${creditsNum(c)} credits, costs you ${dollars(Number(input.value) / factor())}`; };
  function showExamples() {
    free(freeUser, freeUserHint); free(freeTeam, freeTeamHint);
    const line = (what, detail, model, t) => el('div', { class: 'example' }, el('div', {}, el('strong', {}, what), el('span', { class: 'muted' }, ` ${detail}, ${model}`)),
      el('div', {}, `costs you ${dollars(ourCost(model, t))} · user pays ${creditsNum(creditsOf(model, t))} credits`));
    const reply = creditsOf(tutor.value, s.averages.tutorReply), covers = reply > 0 ? Math.floor(Number(freeUser.value) * 100 / reply) : null;
    examples.replaceChildren(
      line('Tutor reply', '5k new · 5k from cache · 1k out', tutor.value, s.averages.tutorReply),
      line('Graded answer', 'same tokens', grading.value, s.averages.gradedAnswer),
      line('Course build', '350k new · 100k out', builder.value, s.averages.courseBuild),
      covers !== null && el('p', { class: 'muted' }, `Free start covers ≈ ${covers.toLocaleString('en')} tutor replies.`));
  }
  for (const i of [markup, freeUser, freeTeam, tutor, grading, builder, ...MODEL_NAMES.flatMap((m) => Object.values(rate[m]))]) i.addEventListener('input', showExamples);
  const pricingCard = settingsCard('Pricing', '1 credit = 1 cent of what the user pays.', [
    el('label', {}, 'Markup: I charge', unitInput(markup, '%', 'post'), 'on top of my AI cost'), el('p', { class: 'muted' }, '200% means the user pays 3× what the AI costs me.'),
    el('label', {}, 'Free start for a new user', unitInput(freeUser, '$')), freeUserHint,
    el('label', {}, 'Free start for a new team', unitInput(freeTeam, '$')), freeTeamHint,
    el('label', {}, 'Warn when credits fall below', unitInput(alert, '% of the last top-up', 'post')),
    el('h3', { class: 'settings-sub' }, 'What this means in practice'), examples],
  () => ({ markupPercent: Number(markup.value), freeStartUser: Number(freeUser.value), freeStartTeam: Number(freeTeam.value), alertPercent: Number(alert.value) }));

  // plans: name, credits, discount; the price is computed (1 credit = 1 cent)
  const planRows = [], planList = el('div', { class: 'plan-list' });
  const addPlan = (p) => {
    const row = { id: p.id, name: el('input', { type: 'text', value: p.name, maxLength: 40, placeholder: 'Name', 'aria-label': 'Plan name' }),
      credits: numField(p.credits, { min: 1, step: 1, placeholder: 'Credits', 'aria-label': 'Credits' }),
      discount: numField(p.discountPercent, { max: 99, step: 1, 'aria-label': 'Discount %' }), price: el('strong', { class: 'plan-computed' }) };
    const show = () => { row.price.textContent = planPriceText({ credits: Number(row.credits.value), discountPercent: Number(row.discount.value) }); };
    row.credits.addEventListener('input', show); row.discount.addEventListener('input', show); show();
    for (const i of [row.name, row.credits, row.discount]) i.addEventListener('input', () => showSummary());
    row.node = el('div', { class: 'plan-row' }, row.name, row.credits, unitInput(row.discount, '% off', 'post'), row.price,
      el('button', { type: 'button', onclick: () => { planRows.splice(planRows.indexOf(row), 1); row.node.remove(); showSummary(); } }, 'Remove'));
    planRows.push(row);
    planList.append(row.node);
  };
  s.plans.forEach(addPlan);
  const plansCard = settingsCard('Plans', 'What users and Team admins can ask for on Add credits. The price is the credits in dollars (1 credit = 1 cent) minus the discount.', [
    planList, el('div', {}, el('button', { type: 'button', onclick: () => addPlan({ id: '', name: '', credits: 1000, discountPercent: 0 }) }, '+ Add plan'))],
  () => ({ plans: planRows.map((r) => ({ id: r.id, name: r.name.value, credits: Number(r.credits.value), discountPercent: Number(r.discount.value) })) }));

  // what users get for their money: one row per plan and per $1, from the live inputs of the other cards (same math as the examples)
  const summary = el('div', {});
  function showSummary() {
    const reply = creditsOf(tutor.value, s.averages.tutorReply), graded = creditsOf(grading.value, s.averages.gradedAnswer), build = creditsOf(builder.value, s.averages.courseBuild);
    const per = (credits, unit) => (unit > 0 ? Math.floor(credits / unit).toLocaleString('en') : '—');
    const row = (label, credits, price) => {
      const cost = credits / 100 / factor(), builds = build > 0 ? Math.floor(credits / build) : 0;
      return el('tr', {}, adminCell('', el('strong', {}, label)), adminCell('Price the user pays', dollars(price)), adminCell('Credits', creditsNum(credits)), adminCell('≈ tutor replies', per(credits, reply)),
        adminCell('≈ graded answers', per(credits, graded)), adminCell('≈ course builds', builds >= 1 ? builds.toLocaleString('en') : '—'), adminCell('Your AI cost', dollars(cost)), adminCell('Your profit', dollars(price - cost)));
    };
    summary.replaceChildren(adminTable(['', 'Price the user pays', 'Credits', '≈ tutor replies', '≈ graded answers', '≈ course builds', 'Your AI cost', 'Your profit'],
      [...planRows.map((p) => { const credits = Number(p.credits.value) || 0; return row(p.name.value || 'New plan', credits, Math.round(credits * (1 - (Number(p.discount.value) || 0) / 100)) / 100); }),
        row('Per $1 (100 credits)', 100, 1)]));
  }
  const summaryCard = el('section', { class: 'panel settings-card bld-form' }, el('h2', {}, 'What users get for their money'),
    el('p', { class: 'muted' }, 'Estimates from this install’s average usage.'), summary);
  for (const i of [markup, tutor, grading, builder, ...MODEL_NAMES.flatMap((m) => Object.values(rate[m]))]) i.addEventListener('input', showSummary);

  // course limits
  const limit = (value) => el('input', { type: 'number', min: 0, step: 1, value: value ?? '', placeholder: 'No limit' });
  const learnerLimit = limit(s.learnerCourseLimit), createLimit = limit(s.authorCreateLimit);
  const limitsCard = settingsCard('Course limits', '', [
    el('label', {}, 'Courses a learner can take', learnerLimit), el('p', { class: 'muted' }, 'Public and team courses both count, a user’s own never do. Empty means no limit, 0 means none.'),
    el('label', {}, 'Courses a team author can create', createLimit)],
  () => ({ learnerCourseLimit: num(learnerLimit), authorCreateLimit: num(createLimit) }));

  showExamples();
  showSummary();
  return [modelsCard, pricingCard, plansCard, summaryCard, limitsCard, details];
}

// pending requests with Approve / Decline, then the latest handled ones
function requestsPanel(list) {
  const act = (r, what) => adminDo(() => api(`/admin/credit-requests/${r.id}/${what}`, 'POST'));
  const row = (r) => el('tr', {},
    adminCell('', el('span', { class: 'member-link' }, el('span', { class: 'member-name' }, el('strong', {}, r.wallet.name), chip(r.wallet.kind === 'team' ? 'Team' : 'User', 'role')),
      r.wallet.kind === 'team' && el('span', { class: 'muted member-email wrap' }, r.askedByMember ? `asked by ${r.by} for team ${r.wallet.name}` : `asked by ${r.by}`))),
    adminCell('Plan', r.plan ? `${r.plan.name} · ${r.plan.credits.toLocaleString('en')} credits · ${planPriceText(r.plan)}` : el('div', {}, `Custom: ${r.credits.toLocaleString('en')} credits (${usd(r.price)})`, r.note && el('div', { class: 'muted req-note' }, `“${r.note}”`))),
    adminCell('Asked', when(r.at)),
    adminCell('Status', r.status === 'pending' ? 'Waiting' : r.status === 'approved' ? 'Approved' : 'Declined'),
    adminCell('', r.status === 'pending' ? el('div', { class: 'req-actions' }, el('button', { class: 'primary', onclick: () => act(r, 'approve') }, 'Approve'), el('button', { onclick: () => act(r, 'decline') }, 'Decline')) : ''));
  return list.length ? adminTable(['Who', 'Plan', 'Asked', 'Status', ''], list.map(row))
    : el('p', { class: 'muted admin-empty' }, 'No credit requests yet. They appear here when a user, Team admin or team member asks for credits.');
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
    body.className = tab === 'settings' ? '' : 'panel table-panel';
    body.replaceChildren(tab === 'users'
      ? adminTable(['User', 'Permissions', 'Team', 'Courses created', 'Courses started', 'Credits', 'Course limits', 'Last active', ''], users.map(userRow))
      : tab === 'requests' ? requestsPanel(requests)
      : tab === 'approvals' ? (approvals.length ? approvalsTable(approvals, () => route()) : el('p', { class: 'muted admin-empty' }, 'No courses are waiting. A new course from an author who is not an Admin appears here.'))
      : el('div', { class: 'settings-tab' }, scanPanel(scan), ...settingsCards(settings, scan)));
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
