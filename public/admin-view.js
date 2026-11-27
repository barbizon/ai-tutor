/* ---------- platform admin: the Admin page (Users and Companies tabs) ---------- */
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

// runs an admin action, then redraws the page; the signed-in user is reloaded because they may have changed their own role
async function adminDo(fn) {
  try { await fn(); currentUser = await api('/session'); route(); } catch (x) { notice('That did not work', x.message); }
}

const adminCell = (label, ...kids) => { const c = el('td', {}, ...kids); c.dataset.label = label; return c; };
const adminTable = (heads, rows) => el('div', { class: 'table-scroll' }, el('table', { class: 'team-table' },
  el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', {}, h)))), el('tbody', {}, ...rows)));

function userRow(u) {
  const self = u.id === currentUser.id;
  const actions = [[u.admin ? 'Remove admin' : 'Make admin', () => adminDo(() => api(`/admin/users/${u.id}/admin`, 'POST', { on: !u.admin }))],
    ['Rename', () => renameModal('Rename user', u.name, (name) => api(`/admin/users/${u.id}/rename`, 'POST', { name }).then(() => route()))]];
  if (!self && !u.admin) actions.push(u.blocked ? ['Unblock', () => adminDo(() => api(`/admin/users/${u.id}/block`, 'POST', { on: false }))] : ['Block', async () => {
    const ok = await confirmModal({ title: `Block ${u.name}?`, action: 'Block', danger: true,
      text: 'They cannot open the app until you unblock them. Their courses and progress stay.' });
    if (ok) adminDo(() => api(`/admin/users/${u.id}/block`, 'POST', { on: true }));
  }]);
  if (!self) actions.push(['Delete user', async () => {
    const ok = await confirmModal({ title: `Delete ${u.name}?`, action: 'Delete user', danger: true,
      text: `${u.name}’s account and all their runs are removed. The courses they created pass to you.${u.company ? ` They leave ${u.company}.` : ''} This cannot be undone.` });
    if (ok) adminDo(() => api(`/admin/users/${u.id}`, 'DELETE'));
  }]);
  const row = el('tr', {},
    adminCell('', el('span', { class: 'member-link' },
      el('span', { class: 'member-name' }, el('strong', {}, u.name), u.admin && chip('Admin', 'role'), u.blocked && chip('Blocked', 'role')),
      el('span', { class: 'muted member-email' }, u.email))),
    adminCell('Company', u.company ?? '—'), adminCell('Courses created', String(u.coursesCreated)), adminCell('Runs', String(u.runs)),
    adminCell('Last active', when(u.lastActive)), adminCell('', menu(actions)));
  row.lastChild.classList.add('actions');
  return row;
}

function companyRow(c) {
  const actions = [['Rename', () => renameModal('Rename company', c.name, (name) => api(`/admin/companies/${c.id}/rename`, 'POST', { name }).then(() => route()))],
    ['Delete company', async () => {
      const ok = await confirmModal({ title: `Delete ${c.name}?`, action: 'Delete company', danger: true,
        text: `The company, its invite code and its assigned courses are removed. Its ${c.members} member${c.members === 1 ? '' : 's'} stay as users with their courses and progress.` });
      if (ok) adminDo(() => api(`/admin/companies/${c.id}`, 'DELETE'));
    }]];
  const row = el('tr', {},
    adminCell('', el('a', { class: 'member-link', href: `#/team/c/${c.id}` }, el('strong', {}, c.name))),
    adminCell('Members', String(c.members)), adminCell('Admins', c.admins.join(', ') || '—'),
    adminCell('Invite code', el('code', {}, c.inviteCode)),
    adminCell('Created', new Date(c.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })), adminCell('', menu(actions)));
  row.lastChild.classList.add('actions');
  return row;
}

async function showAdmin() {
  const [users, companies] = await Promise.all([api('/admin/users'), api('/admin/companies')]);
  let tab = 'users';
  try { tab = localStorage.getItem(ADMIN_TAB_KEY) === 'companies' ? 'companies' : 'users'; } catch { /* no storage */ }
  const body = el('section', { class: 'panel table-panel' });
  const tabs = el('div', { class: 'cat-filter admin-tabs' });
  const draw = () => {
    for (const b of tabs.children) b.classList.toggle('active', b.dataset.value === tab);
    body.replaceChildren(tab === 'users'
      ? adminTable(['User', 'Company', 'Courses created', 'Runs', 'Last active', ''], users.map(userRow))
      : companies.length ? adminTable(['Company', 'Members', 'Admins', 'Invite code', 'Created', ''], companies.map(companyRow))
        : el('p', { class: 'muted admin-empty' }, 'No companies yet.'));
  };
  for (const [key, label] of [['users', `Users (${users.length})`], ['companies', `Companies (${companies.length})`]]) {
    const b = el('button', { class: 'cat-chip', onclick: () => {
      tab = key;
      try { localStorage.setItem(ADMIN_TAB_KEY, key); } catch { /* no storage */ }
      draw();
    } }, label);
    b.dataset.value = key;
    tabs.append(b);
  }
  draw();
  return [header('Admin', 'Everyone and every company on this platform.'), tabs, body];
}
