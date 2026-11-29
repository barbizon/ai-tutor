/* ---------- course builder: #/builder (list + new course) and #/builder/<bid> ---------- */
const PHASE_LABEL = { interview: 'Planning with AI', outline: 'Outline to approve', generating: 'Writing', stopped: 'Paused', review: 'Ready to review', published: 'Published' };
const BUILDER_TOOLS = { propose_outline: 'outline proposed', write_file: 'file written', read_file: 'file read', list_files: 'files listed', write_notes: 'notes saved', validate: 'draft checked' };

const phaseChip = (phase) => el('span', { class: `chip phase ${phase}` }, PHASE_LABEL[phase] ?? phase);

// reads a server-sent-event response, one parsed event at a time
async function readEvents(res, onEvent) {
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const chunks = buf.split('\n\n'); buf = chunks.pop();
    for (const c of chunks) onEvent(JSON.parse(c.replace(/^data: /, '')));
  }
}

/* the "Add missing steps" action on All courses */
function fillStepsDialog(c) {
  const err = el('div', { class: 'error' });
  const close = openModal(el('div', { class: 'setup' },
    el('h2', {}, `${c.icon} ${c.title}`),
    el('p', { class: 'muted' }, `${c.missingSteps} lesson${c.missingSteps === 1 ? ' has' : 's have'} no written steps yet (explanations, questions and tasks). The AI writes them into a draft; nothing changes until you publish it.`),
    err,
    el('div', { class: 'modal-actions' }, el('button', { class: 'primary', onclick: async () => {
      try { const b = await api('/builds/fill-steps', 'POST', { courseId: c.id }); close(); location.hash = `#/builder/${b.id}`; }
      catch (x) { err.textContent = x.message; }
    } }, 'Write steps'))));
}

// the languages a course can still be translated into: not its own, not one it already has
const translateTargets = (c, translations) => COURSE_LANGUAGES.filter(([code]) => code !== c.language && !translations.some((t) => t.language === code));

function translateDialog(c, translations) {
  const err = el('div', { class: 'error' });
  const language = el('select', {}, ...translateTargets(c, translations).map(([code, name]) => el('option', { value: code }, name)));
  const close = openModal(el('div', { class: 'setup' },
    el('h2', {}, `${c.icon} Translate ${c.title}`),
    el('p', { class: 'muted' }, 'The AI writes a separate course in the new language, with the same lessons and steps. Progress, ratings and insights start fresh, and later edits to one course do not change the other. Nothing is published until you review the draft.'),
    el('label', {}, 'Translate into', language),
    err,
    el('div', { class: 'modal-actions' }, el('button', { onclick: () => close() }, 'Cancel'), el('button', { class: 'primary', onclick: async () => {
      try { const b = await api('/builds/translate', 'POST', { courseId: c.id, language: language.value }); close(); location.hash = `#/builder/${b.id}`; }
      catch (x) { err.textContent = x.message; }
    } }, 'Translate'))));
}

async function showBuilder(bid) {
  const courses = await api('/courses');
  if (!bid) return showBuilderList(courses);
  if (bid === 'new') return showNewCourse(courses);
  return showBuild(courses, bid);
}

/* ---------- list of builds ---------- */
// "Upload course": pick a downloaded course file; it is checked first and installed only when it has no errors
function uploadCourse() {
  const input = el('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    try {
      const res = await fetch('/api/courses/upload', { method: 'POST', body: await input.files[0].text() });
      const data = await res.json();
      if (res.status === 409 && data.errors) {
        const close = openModal(el('div', {}, el('h2', {}, 'This course was not installed'),
          el('p', { class: 'muted' }, 'Fix these problems in the file and upload it again.'),
          el('ul', { class: 'val-list errors' }, ...data.errors.map((e) => el('li', {}, e))),
          el('div', { class: 'modal-actions' }, el('button', { class: 'primary', onclick: () => close() }, 'OK'))));
      } else if (!res.ok) notice('The upload did not work', data.error);
      else location.hash = `#/course/${data.courseId}`;
    } catch (x) { notice('The upload did not work', x.message); }
  });
  input.click();
}

async function showBuilderList(courses) {
  const builds = await api('/builds');
  const createBtn = () => el('button', { class: 'primary', onclick: () => { location.hash = '#/builder/new'; } }, '+ New course');
  const list = el('div', { class: 'bld-list' });
  for (const b of builds) {
    const row = el('article', { class: 'bld-row' },
      el('div', { class: 'bld-row-main' },
        el('h3', {}, b.title, el('span', { class: 'chip kind' }, { new: 'New course', 'fill-steps': 'Write steps', revise: 'Improve lesson', translate: 'Translate' }[b.kind]), languageChip(b.language, true), b.category && chip(b.category, 'cat')),
        el('div', { class: 'muted bld-row-sub' }, `Updated ${timeAgo(b.updatedAt)} · ${b.model}`),
        b.progress.total ? unitsBar(b.progress) : ''),
      phaseChip(b.phase),
      el('div', { class: 'bld-row-actions' },
        el('button', { class: 'primary', onclick: () => { location.hash = `#/builder/${b.id}`; } }, 'Open'),
        el('button', { class: 'danger-text', onclick: async () => {
          const ok = await confirmModal({ title: 'Delete this draft?', action: 'Delete draft', danger: true,
            text: `"${b.title}" and its draft will be removed. A course that was already published is not touched.` });
          if (ok) { await api(`/builds/${b.id}`, 'DELETE'); showBuilder(null); }
        } }, 'Delete')));
    list.append(row);
  }
  const body = builds.length ? list
    : empty('practice', 'No courses in the Course builder yet', 'Describe your course. The AI asks a few questions, proposes an outline and writes the lessons.', createBtn());
  app.replaceChildren(shell('builder', courses, [
    el('div', { class: 'bld-list-head' },
      header('Course builder', 'Courses you are creating with the AI, and written steps being added to existing courses.'),
      el('div', { class: 'head-buttons' }, el('button', { onclick: uploadCourse }, 'Upload course'), builds.length ? createBtn() : '')),
    body]));
}

const MATERIAL_MAX_FILES = 5;
const MATERIAL_MAX_BYTES = 10 * 1024 * 1024;
const fileSize = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// the files the owner attached to a new course, with how the AI uses them
function materialsCard(b) {
  if (!b.materials?.length) return '';
  return el('section', { class: 'bld-card mat-card' },
    el('strong', {}, 'Your materials'),
    el('span', { class: 'muted' }, b.materialsMode === 'exact' ? 'The course follows these files exactly.' : 'The AI uses these files as the main source.'),
    el('ul', { class: 'mat-list' }, ...b.materials.map((m) => el('li', {}, el('span', { class: 'mat-name' }, m.name), el('span', { class: 'muted' }, fileSize(m.size)),
      m.problem && el('span', { class: 'error' }, m.problem)))));
}

/* ---------- new course: its own full-width screen ---------- */
async function showNewCourse(courses) {
  const title = el('input', { type: 'text', placeholder: 'e.g. Intro to Kubernetes' });
  const category = el('input', { type: 'text', placeholder: 'e.g. Software architecture', maxLength: 60 });
  category.setAttribute('list', 'category-options');
  const options = el('datalist', { id: 'category-options' },
    ...[...new Set(courses.map((c) => c.category).filter(Boolean))].sort().map((name) => el('option', { value: name })));
  // fixed once the course is created; the default is the author's own course language
  const language = el('select', {}, ...COURSE_LANGUAGES.map(([code, name]) => el('option', { value: code }, name)));
  language.value = currentUser.courseLanguage;
  const desc = el('textarea', { rows: 10, placeholder: 'Who is it for, what should they be able to do afterwards, how deep, anything the course must cover or skip.' });
  const err = el('div', { class: 'error' });
  /* the owner's materials: chosen here, uploaded right after the build is created */
  const files = [];
  const fileErr = el('div', { class: 'error' });
  const fileRows = el('ul', { class: 'mat-list' });
  const exact = el('input', { type: 'checkbox' });
  const exactBox = el('label', { class: 'mat-exact', hidden: true }, exact, el('span', {}, 'Follow my files exactly (same modules, lessons and order)'),
    el('span', { class: 'muted' }, 'Unchecked: the AI uses them as the main source but may merge, split or add lessons, and says why.'));
  const renderFiles = () => {
    fileRows.replaceChildren(...files.map((f, i) => el('li', {}, el('span', { class: 'mat-name' }, f.name), el('span', { class: 'muted' }, fileSize(f.size)),
      el('button', { class: 'cm-x', title: 'Remove this file', ariaLabel: `Remove ${f.name}`, onclick: () => { files.splice(i, 1); renderFiles(); } }, '✕'))));
    exactBox.hidden = !files.length;
  };
  const addFiles = (list) => {
    fileErr.textContent = '';
    for (const f of list) {
      if (!/\.(pdf|docx|md|txt)$/i.test(f.name)) fileErr.textContent = `${f.name}: use a PDF, Word, Markdown or text file.`;
      else if (f.size > MATERIAL_MAX_BYTES) fileErr.textContent = `${f.name} is over 10 MB.`;
      else if (files.length >= MATERIAL_MAX_FILES) fileErr.textContent = `You can add up to ${MATERIAL_MAX_FILES} files.`;
      else files.push(f);
    }
    renderFiles();
  };
  const picker = el('input', { type: 'file', multiple: true, accept: '.pdf,.docx,.md,.txt', hidden: true, onchange: () => { addFiles([...picker.files]); picker.value = ''; } });
  const drop = el('div', { class: 'mat-drop', tabIndex: 0, role: 'button', onclick: () => picker.click(),
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); picker.click(); } } },
    el('strong', {}, 'Choose files or drop them here'), el('span', { class: 'muted' }, `Up to ${MATERIAL_MAX_FILES} files: PDF, Word, Markdown or text, 10 MB each`));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
  const start = el('button', { class: 'primary', onclick: async () => {
    err.textContent = '';
    start.disabled = true;
    let b = null;
    try {
      b = await api('/builds', 'POST', { title: title.value, description: desc.value, category: category.value, language: language.value,
        ...(files.length ? { withMaterials: true, followExactly: exact.checked } : {}) });
      for (const f of files) {
        const res = await fetch(`/api/builds/${b.id}/materials?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
        if (!res.ok) throw new Error((await res.json()).error || 'Could not upload the files.');
      }
      location.hash = `#/builder/${b.id}`;
    } catch (x) {
      if (b && files.length) await api(`/builds/${b.id}`, 'DELETE').catch(() => {});      // no half-made build without its files
      err.textContent = x.message;
      start.disabled = false;
    }
  } }, 'Plan the course with AI');
  const form = el('section', { class: 'bld-form bld-form-wide' },
    el('label', {}, 'Title', title),
    el('label', {}, 'Category', category, options),
    el('label', {}, 'Language', language),
    el('label', {}, 'Description', desc),
    el('div', { class: 'mat-field' }, el('strong', {}, 'Your materials (optional)'), drop, picker, fileErr, fileRows, exactBox),
    el('ol', { class: 'bld-steps muted' },
      el('li', {}, 'The AI asks only the questions it still needs answered.'),
      el('li', {}, 'It proposes an outline for you to approve.'),
      el('li', {}, 'It writes and checks every lesson. You review and publish.')),
    err,
    el('div', { class: 'modal-actions' },
      el('button', { onclick: () => { location.hash = '#/builder'; } }, 'Cancel'), start));
  app.replaceChildren(shell('builder', courses, [
    el('div', { class: 'bld-list-head' },
      el('header', { class: 'page-head' }, el('a', { class: 'crumb', href: '#/builder' }, '← Course builder'), el('h1', {}, 'New course'))),
    form]));
  title.focus();
}

// "3 of 12 units" bar
function unitsBar({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const fill = el('div', { class: 'bar-fill' });
  fill.style.width = pct + '%';
  return el('div', { class: 'bld-progress' }, el('div', { class: 'bar' }, fill), el('span', { class: 'muted' }, `${done} / ${total}`));
}

const unitDone = (b) => ({ done: b.units.filter((u) => u.status === 'done').length, total: b.units.length });
const tokens = (n) => compact(n);

/* ---------- line diff for revise builds ---------- */
// LCS line diff: [{ t: '=' | '+' | '-', text }]
function lineDiff(before, after) {
  const a = before === null ? [] : before.split('\n'), b = after.split('\n');
  const m = a.length, n = b.length;
  const lcs = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { out.push({ t: '=', text: a[i] }); i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ t: '-', text: a[i++] });
    else out.push({ t: '+', text: b[j++] });
  }
  while (i < m) out.push({ t: '-', text: a[i++] });
  while (j < n) out.push({ t: '+', text: b[j++] });
  return out;
}

// changed lines in green/red; unchanged runs collapse to one clickable row, keeping 3 lines of context
function diffFile(c) {
  const lines = lineDiff(c.before, c.after);
  const added = lines.filter((l) => l.t === '+').length, removed = lines.filter((l) => l.t === '-').length;
  const body = el('pre', { class: 'diff-body' });
  const row = (l) => el('div', { class: `diff-line ${{ '+': 'add', '-': 'del', '=': '' }[l.t]}` }, el('span', { class: 'mark' }, l.t === '=' ? '' : l.t), l.text || ' ');
  const CTX = 3;
  const keep = lines.map((l, i) => l.t !== '=' || lines.slice(Math.max(0, i - CTX), i + CTX + 1).some((x) => x.t !== '='));
  for (let i = 0; i < lines.length;) {
    if (keep[i]) { body.append(row(lines[i])); i++; continue; }
    let end = i;
    while (end < lines.length && !keep[end]) end++;
    const hidden = lines.slice(i, end);
    const gap = el('button', { class: 'diff-gap', onclick: () => gap.replaceWith(...hidden.map(row)) }, `${hidden.length} unchanged line${hidden.length === 1 ? '' : 's'}`);
    body.append(gap);
    i = end;
  }
  return el('section', { class: 'diff-file' },
    el('div', { class: 'file-head' }, el('strong', {}, c.path), c.before === null && el('span', { class: 'chip' }, 'new file'),
      el('span', { class: 'diff-stat' }, el('span', { class: 'a' }, `+${added}`), ' ', el('span', { class: 'd' }, `−${removed}`))),
    body);
}

/* ---------- one build ---------- */
async function showBuild(courses, bid) {
  let data = await api(`/builds/${bid}`);
  const b0 = () => data.build;
  let streaming = false, poll = null, left = false;
  let viewPath = null;
  let fixText = '';
  let showFix = false;          // review: the diff of the last Fix with AI call instead of the file viewer

  const top = el('header', { class: 'topbar bld-top' });
  const body = el('div', { class: 'bld-body' });

  const lessonTitles = () => {
    const out = { course: 'Course files' };
    for (const m of b0().outline?.modules ?? []) for (const l of m.lessons) out[l.id] = l.title;
    if (b0().itemId) out[b0().itemId] = b0().title;
    return out;
  };

  /* header: title, phase, stats and every control of the current phase */
  function renderTop() {
    const b = b0(), v = data.validation;
    const tools = [];
    const u = b.usage;
    if (u.input + u.output + u.cached) tools.push(el('span', { class: 'tool-chip static', title: 'AI usage of this draft, in tokens: new input, cached (reused) input, output' },
      `${tokens(u.input)} new · ${tokens(u.cached)} cached · ${tokens(u.output)} out`));
    if (b.units.length && b.phase !== 'review' && b.phase !== 'published') {
      const p = unitDone(b);
      tools.push(el('span', { class: 'tool-chip static' }, `${p.done} / ${p.total} parts written`));
    }
    const buttons = [];
    if (b.phase === 'generating') buttons.push(el('button', { title: 'Pause writing. Resume continues where it stopped', onclick: () => act('stop') }, 'Pause'));
    if (b.phase === 'stopped') buttons.push(el('button', { class: 'primary', onclick: () => act('resume') }, 'Resume'));
    if (b.phase === 'review') {
      const ne = v?.errors.length ?? 0, nc = (b.comments ?? []).length;
      const todo = [ne && `${ne} error${ne === 1 ? '' : 's'}`, nc && `${nc} comment${nc === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
      buttons.push(el('button', { disabled: streaming || !todo, title: todo ? `Fix ${todo}` : 'No errors and no comments', onclick: fixWithAi }, 'Fix with AI'));
      buttons.push(el('button', { class: 'primary', disabled: streaming || !!v?.errors.length, title: v?.errors.length ? 'Fix every error before publishing' : '', onclick: publish }, 'Publish'));
    }
    if (b.phase === 'published') buttons.push(el('button', { class: 'primary', onclick: () => { location.hash = '#/all'; } }, 'Open All courses'));
    buttons.push(el('button', { class: 'danger-text', onclick: remove }, 'Delete draft'));
    top.replaceChildren(
      el('a', { class: 'back-link', href: '#/builder', title: 'Course builder' }, '←'),
      el('span', { class: 'top-icon bld-icon' }, b.outline?.icon ?? '🛠️'),
      el('strong', { class: 'top-title bld-title' }, b.outline?.title ?? b.title),
      phaseChip(b.phase),
      el('div', { class: 'top-tools' }, ...tools, ...buttons));
  }

  async function reload() {
    data = await api(`/builds/${bid}`);
    renderAll();
  }

  async function act(name) {
    try { await api(`/builds/${bid}/${name}`, 'POST'); await reload(); }
    catch (x) { alert2(x.message); }
  }
  function alert2(text) { body.prepend(el('div', { class: 'error bld-err' }, text)); }

  async function remove() {
    const ok = await confirmModal({ title: 'Delete this draft?', action: 'Delete draft', danger: true,
      text: 'The draft and the conversation are removed. A course that was already published is not touched.' });
    if (!ok) return;
    left = true;
    await api(`/builds/${bid}`, 'DELETE');
    location.hash = '#/builder';
  }

  async function publish() {
    try { const r = await api(`/builds/${bid}/publish`, 'POST'); await reload(); return r; }
    catch (x) { alert2(x.message); await reload(); }
  }

  /* ---------- interview / outline ---------- */
  let scroll, input, outlineAside;
  function renderChat() {
    scroll = el('div', { class: 'scroll bld-scroll' });
    input = el('textarea', { rows: 1, placeholder: 'Your answer. Enter adds a line, Ctrl+Enter sends.' });
    scroll.append(materialsCard(b0()));
    for (const m of data.messages) scroll.append(messageEl(m));
    const autosize = () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 2 + 'px'; };
    const submit = () => {
      if (streaming) return;
      const text = input.value.trim();
      if (!text) return;
      input.value = ''; autosize();
      sendTurn(text);
    };
    const bar = el('div', { class: 'inputbar' }, input, el('button', { class: 'primary', title: 'Ctrl+Enter', onclick: submit }, 'Send'));
    input.addEventListener('input', autosize);
    // Enter adds a line; Ctrl/Cmd+Enter (or Send) sends
    input.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || !(ev.ctrlKey || ev.metaKey)) return;
      ev.preventDefault();
      submit();
    });
    pickInto = (text) => {
      const fill = text.match(/^(.*?)\s*(…|\.\.\.)$/);
      if (!fill) return sendTurn(text);
      input.value = fill[1] + ' — because '; autosize(); input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    };
    outlineAside = el('aside', { class: 'bld-outline' });
    body.replaceChildren(el('div', { class: 'bld-chat' }, el('div', { class: 'chatpane' }, scroll, bar), outlineAside));
    renderOutline();
    renderChoices();
    scroll.scrollTop = scroll.scrollHeight;
    if (!data.messages.length && !streaming) sendTurn(null);
  }
  let pickInto = () => {};

  function renderChoices() {
    scroll.querySelector('.choices')?.remove();
    const last = scroll.lastElementChild;
    if (!last || !last.classList.contains('tutor')) return;
    const { choices } = splitChoices(last.raw ?? '');
    if (!choices.length) return;
    scroll.append(el('div', { class: 'choices' }, ...choices.map((c) =>
      el('button', { class: 'choice', disabled: streaming, onclick: () => pickInto(c) }, c))));
    scroll.scrollTop = scroll.scrollHeight;
  }

  function renderOutline() {
    const o = b0().outline;
    outlineAside.hidden = !o;
    if (!o) return;
    const mods = o.modules.map((m) => el('section', { class: 'ol-module' },
      el('h4', {}, m.title), m.goal && el('p', { class: 'muted ol-goal' }, m.goal),
      el('ul', {}, ...m.lessons.map((l) => el('li', {}, el('strong', {}, l.title, l.gate && el('span', { class: 'chip gate', title: 'Learners must pass this lesson’s assessment to move on' }, 'must pass')),
        l.goal && el('span', { class: 'muted' }, l.goal))),
        m.exam && el('li', { class: 'ol-exam' }, el('strong', {}, m.exam.title, el('span', { class: 'chip' }, 'Exam')),
          el('span', { class: 'muted' }, Object.entries(m.exam.rubricSplit).map(([k, n]) => `${k} ${n}`).join(' · '))))));
    outlineAside.replaceChildren(
      el('div', { class: 'ol-head' },
        el('h3', {}, 'Outline'),
        el('div', { class: 'chips' }, languageChip(b0().language, true), o.category && chip(o.category, 'cat'), chip(o.style === 'deep' ? 'Deep' : 'Practical'), chip(`Pass mark ${o.defaultPassMark}`),
          chip(`${o.modules.reduce((n, m) => n + m.lessons.length, 0)} lessons`))),
      el('div', { class: 'ol-scroll' }, o.description && el('p', { class: 'ol-desc' }, o.description), ...mods),
      el('div', { class: 'ol-foot' },
        el('button', { class: 'primary', disabled: streaming || b0().phase !== 'outline', onclick: () => act('approve') }, 'Approve and write the course'),
        el('span', { class: 'muted' }, 'or type what you want changed')));
  }

  async function sendTurn(message) {
    if (streaming) return;
    streaming = true; input.disabled = true; renderOutline(); renderTop();
    scroll.querySelector('.choices')?.remove();
    if (message !== null) scroll.append(lineEl('learner', '> ' + message));
    let box = null, raw = '';
    try {
      const res = await fetch(`/api/builds/${bid}/turn`, { method: 'POST', body: JSON.stringify({ message }) });
      if (res.status === 409) { scroll.append(lineEl('system', 'The AI is still answering. Wait a moment.')); return; }
      if (!res.ok) { scroll.append(lineEl('system', errText((await res.json()).error))); return; }
      await readEvents(res, (e) => {
        if (e.type === 'text') {
          raw += e.delta;
          if (!box) { box = tutorEl(''); scroll.append(box); }
          box.raw = raw; box.innerHTML = marked.parse(splitChoices(raw).text);
        } else if (e.type === 'tool') {
          box = null; raw = '';
          scroll.append(lineEl('tool', `· ${BUILDER_TOOLS[e.name.replace(/^mcp__builder__/, '')] ?? e.name}`));
        } else if (e.type === 'error') scroll.append(lineEl('system', e.message));
        scroll.scrollTop = scroll.scrollHeight;
      });
    } catch (x) {
      scroll.append(lineEl('system', x.message));
    } finally {
      streaming = false;
      refreshCredits();
      if (!left) {
        input.disabled = false; input.focus();
        data = await api(`/builds/${bid}`);
        renderTop(); renderOutline(); renderChoices();
      }
    }
  }

  /* ---------- generating / stopped ---------- */
  function renderUnits() {
    const b = b0(), titles = lessonTitles();
    const p = unitDone(b);
    const failed = b.units.filter((u) => u.status === 'failed').length;
    const rows = b.units.map((u) => {
      const icon = { todo: '◦', running: '', done: '✓', failed: '✕' }[u.status];
      return el('li', { class: `unit ${u.status}` },
        el('span', { class: 'unit-icon' }, u.status === 'running' ? el('span', { class: 'spin' }) : icon),
        el('div', { class: 'unit-main' }, el('strong', {}, titles[u.id] ?? u.id),
          ...(u.errors ?? []).map((e) => el('div', { class: 'unit-err' }, e))),
        el('span', { class: 'unit-state' }, { todo: 'Waiting', running: 'Writing…', done: 'Written', failed: 'Failed' }[u.status]));
    });
    const note = b.phase === 'stopped' ? 'Paused. Resume continues with the parts not yet written.'
      : 'You can leave this page. The AI keeps writing, and the draft stays in the Course builder.';
    body.replaceChildren(el('div', { class: 'bld-units' }, materialsCard(b),
      el('section', { class: 'bld-card' },
        el('div', { class: 'progress-top' }, el('span', {}, `${p.done} of ${p.total} parts written${failed ? ` · ${failed} failed` : ''}`),
          el('strong', {}, (p.total ? Math.round((p.done / p.total) * 100) : 0) + '%')),
        unitsBar(p), el('p', { class: 'muted bld-note' }, note)),
      el('ul', { class: 'unit-list' }, ...rows)));
  }

  /* ---------- review ---------- */
  const openComments = (path) => (b0().comments ?? []).map((c, index) => ({ ...c, index })).filter((c) => !path || c.path === path);
  const openNote = () => { const n = openComments().length; return n ? `${n} open comment${n === 1 ? '' : 's'} not applied yet.` : ''; };

  function renderReview() {
    const v = data.validation ?? { errors: [], warnings: [] };
    const b = b0();
    const failed = b.units.filter((u) => u.status === 'failed');
    const summary = el('section', { class: 'bld-card bld-validation' },
      el('div', { class: 'val-head' },
        el('span', { class: 'chip ' + (v.errors.length ? 'bad' : 'good') }, v.errors.length ? `${v.errors.length} error${v.errors.length === 1 ? '' : 's'}` : 'No errors'),
        el('span', { class: 'chip' }, `${v.warnings.length} warning${v.warnings.length === 1 ? '' : 's'}`),
        el('span', { class: 'muted' }, v.errors.length ? 'Publishing is off until every error is fixed.' : 'The draft is ready to publish.'),
        el('span', { class: 'muted', id: 'open-note' }, openNote())),
      v.errors.length ? el('ul', { class: 'val-list errors' }, ...v.errors.map((e) => el('li', {}, e))) : '',
      v.warnings.length ? el('ul', { class: 'val-list warnings' }, ...v.warnings.map((e) => el('li', {}, e))) : '',
      failed.length ? el('div', { class: 'muted' }, `Parts that could not be written: ${failed.map((u) => lessonTitles()[u.id] ?? u.id).join(', ')}`) : '');
    const fixBox = el('pre', { class: 'fix-log', hidden: !fixText }, fixText);
    fixBox.id = 'fix-log';
    if (b.kind === 'revise') {
      body.replaceChildren(el('div', { class: 'bld-review' }, summary, fixBox,
        data.changes.length ? el('div', { class: 'diff-list' }, ...data.changes.map(diffFile))
          : el('div', { class: 'muted' }, 'The AI has not changed anything yet.')));
      return;
    }

    const tree = el('nav', { class: 'file-tree', ariaLabel: 'Draft files' });
    const seen = new Set();
    for (const f of data.files) {
      const parts = f.split('/');
      for (let i = 0; i < parts.length - 1; i++) {
        const dir = parts.slice(0, i + 1).join('/');
        if (!seen.has(dir)) { seen.add(dir); tree.append(el('div', { class: 'ft-dir', style: `padding-left:${12 + i * 14}px` }, parts[i] + '/')); }
      }
      const btn = el('button', { class: 'ft-file' + (f === viewPath ? ' active' : ''), style: `padding-left:${12 + (parts.length - 1) * 14}px`, title: f,
        onclick: () => { if (showFix) { showFix = false; viewPath = f; renderReview(); } else openFile(f); } }, parts.at(-1));
      btn.dataset.path = f;
      btn.append(el('span', { class: 'ft-badge', hidden: !openComments(f).length }, String(openComments(f).length)));
      tree.append(btn);
    }
    const viewer = el('article', { class: 'file-view' }, el('div', { class: 'muted file-empty' }, 'Pick a file to read it.'));
    viewer.id = 'file-view';
    const comments = el('section', { class: 'file-comments' });
    comments.id = 'file-comments';
    const changes = data.lastFix ?? [];
    const toggle = changes.length ? el('div', { class: 'fix-diff-bar' },
      el('button', { onclick: () => { showFix = !showFix; renderReview(); } }, showFix ? 'Hide changes from the last fix' : 'Show changes from the last fix'),
      el('span', { class: 'muted' }, `The last fix changed ${changes.length} file${changes.length === 1 ? '' : 's'}.`)) : '';
    const main = showFix && changes.length ? el('div', { class: 'diff-list' }, ...changes.map(diffFile)) : el('div', { class: 'file-col' }, viewer, comments);
    body.replaceChildren(el('div', { class: 'bld-review' }, materialsCard(b), summary, fixBox, toggle,
      el('div', { class: 'bld-files' }, tree, main)));
    if (showFix && changes.length) return;
    if (viewPath && data.files.includes(viewPath)) openFile(viewPath);
    else if (data.files.length) openFile(data.files.includes('course.yaml') ? 'course.yaml' : data.files[0]);
  }

  // the "Comments for the AI" box of the open file, and everything that shows a comment count
  function refreshComments() {
    renderTop();
    for (const btn of document.querySelectorAll('.ft-file')) {
      const n = openComments(btn.dataset.path).length;
      const badge = btn.querySelector('.ft-badge');
      badge.textContent = String(n); badge.hidden = !n;
    }
    const note = document.getElementById('open-note');
    if (note) note.textContent = openNote();
    const box = document.getElementById('file-comments');
    if (!box || !viewPath) return;
    const path = viewPath;
    const input = el('textarea', { rows: 3, placeholder: 'What should the AI change in this file? Enter adds a line, Ctrl/Cmd+Enter adds the comment.', maxLength: 2000 });
    const add = async () => {
      const text = input.value.trim();
      if (!text) return;
      try { data.build = await api(`/builds/${bid}/comments`, 'POST', { path, text }); refreshComments(); }
      catch (x) { alert2(x.message); }
    };
    input.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } };
    const mine = openComments(path);
    const done = (b0().resolvedComments ?? []).filter((c) => c.path === path);
    box.replaceChildren(
      el('h4', {}, 'Comments for the AI'),
      input,
      el('div', { class: 'cm-actions' }, el('button', { class: 'primary', onclick: add }, 'Add comment'),
        el('span', { class: 'muted' }, 'Fix with AI applies your comments to this file.')),
      mine.length ? el('ul', { class: 'cm-list' }, ...mine.map((c) => el('li', {},
        el('span', { class: 'cm-text' }, c.text),
        el('button', { class: 'cm-x', title: 'Remove this comment', ariaLabel: 'Remove this comment', onclick: async () => {
          try { data.build = await api(`/builds/${bid}/comments/${c.index}`, 'DELETE'); refreshComments(); } catch (x) { alert2(x.message); }
        } }, '×')))) : '',
      done.length ? el('details', { class: 'cm-done' }, el('summary', {}, `Done (${done.length})`),
        el('ul', { class: 'cm-list' }, ...done.map((c) => el('li', { class: 'done' }, el('span', { class: 'cm-text' }, c.text))))) : '');
  }

  async function openFile(path) {
    viewPath = path;
    for (const f of document.querySelectorAll('.ft-file')) f.classList.toggle('active', f.dataset.path === path);
    const view = document.getElementById('file-view');
    if (!view) return;
    try {
      const r = await api(`/builds/${bid}/file?path=${encodeURIComponent(path)}`);
      if (viewPath !== path) return;
      const head = el('div', { class: 'file-head' }, el('strong', {}, path), el('span', { class: 'chip' }, 'read-only'));
      const content = path.endsWith('.md') ? el('div', { class: 'tutor file-md', innerHTML: marked.parse(r.text) }) : el('pre', { class: 'file-pre' }, r.text);
      view.replaceChildren(head, content);
      view.scrollTop = 0;
      refreshComments();
    } catch (x) { view.replaceChildren(el('div', { class: 'error' }, x.message)); }
  }

  async function fixWithAi() {
    if (streaming) return;
    streaming = true; fixText = ''; renderTop();
    const log = document.getElementById('fix-log');
    if (log) { log.hidden = false; log.textContent = 'Asking the AI to fix the errors and comments…'; }
    try {
      const res = await fetch(`/api/builds/${bid}/fix`, { method: 'POST' });
      if (!res.ok) { fixText = errText((await res.json()).error); return; }
      await readEvents(res, (e) => {
        if (e.type === 'text') { fixText += e.delta; }
        else if (e.type === 'tool') fixText += `\n· ${BUILDER_TOOLS[e.name.replace(/^mcp__builder__/, '')] ?? e.name}\n`;
        else if (e.type === 'error') fixText += `\n${e.message}`;
        const l = document.getElementById('fix-log');
        if (l) { l.hidden = false; l.textContent = fixText.trim(); l.scrollTop = l.scrollHeight; }
      });
    } catch (x) { fixText = x.message; }
    finally {
      streaming = false;
      refreshCredits();
      if (!left) { data = await api(`/builds/${bid}`); showFix = data.lastFix.length > 0; renderAll(); }
    }
  }

  /* ---------- published ---------- */
  function renderPublished() {
    body.replaceChildren(el('div', { class: 'bld-done' },
      empty('mastery', 'Published', `"${b0().outline?.title ?? b0().title}" is now in All courses.`,
        el('button', { class: 'primary', onclick: () => { location.hash = '#/all'; } }, 'Open All courses'))));
  }

  function renderAll() {
    clearInterval(poll); poll = null;
    renderTop();
    const phase = b0().phase;
    if (phase === 'interview' || phase === 'outline') {
      // keep the chat (and a running turn) when only the outline changed
      if (!document.querySelector('.bld-chat')) renderChat(); else { renderOutline(); renderChoices(); }
    } else if (phase === 'generating' || phase === 'stopped') {
      renderUnits();
      if (phase === 'generating') poll = setInterval(tick, 3000);
    } else if (phase === 'review') renderReview();
    else renderPublished();
  }

  async function tick() {
    try {
      const next = await api(`/builds/${bid}`);
      if (left) return;
      const was = b0().phase;
      data = next;
      if (data.build.phase !== was) renderAll(); else { renderTop(); renderUnits(); }
    } catch { /* one missed poll is fine, the next one retries */ }
  }

  // leaving stops only an interview turn: generation lives on the server
  const stopTurn = () => {
    const p = b0().phase;
    if (streaming && (p === 'interview' || p === 'outline')) return api(`/builds/${bid}/stop`, 'POST').catch(() => {});
  };
  const onHide = () => { const p = b0().phase; if (streaming && (p === 'interview' || p === 'outline')) navigator.sendBeacon(`/api/builds/${bid}/stop`); };
  addEventListener('pagehide', onHide);
  activeBuilder = async () => {
    left = true; clearInterval(poll); removeEventListener('pagehide', onHide);
    await stopTurn();
  };

  const nav = navSidebar('builder', courses);
  app.replaceChildren(layout(nav, el('div', { class: 'console bld-page' }, top, body)));
  root.classList.add('in-console');
  renderAll();
}
