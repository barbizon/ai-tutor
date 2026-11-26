const app = document.getElementById('app');
const TOOL_LABELS = {
  publish_rubric: 'rubric published', record_grade: 'grade recorded', correct_grade: 'grade corrected',
  advance: 'position checked', save_checkpoint: 'checkpoint saved', note_learner: 'note saved', read_course: 'course file read',
};

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node[k] = v;
  }
  for (const c of children) node.append(c);
  return node;
}

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

/* ---------- dashboard ---------- */
async function showDashboard() {
  const courses = await api('/courses');
  const setup = el('div');
  const open = (c) => { showSetup(setup, c); setup.scrollIntoView({ behavior: 'smooth' }); };
  const mine = courses.filter((c) => c.enrollment);
  const fresh = courses.filter((c) => !c.enrollment);

  const mineGrid = el('div', { class: 'grid' });
  for (const c of mine) {
    const e = c.enrollment;
    mineGrid.append(el('div', { class: 'card' },
      el('h2', {}, c.title),
      el('p', { class: 'ok' }, `${e.passedGates}/${e.gatedCount} gates passed`),
      el('p', {}, `Now: ${e.positionTitle ?? 'Completed'}`),
      el('p', {}, `Pass mark ${e.passMark}`),
      el('p', {}, `Last activity ${new Date(e.lastActivityAt).toLocaleString()}`),
      el('div', { class: 'actions' },
        el('button', { class: 'primary', onclick: () => { location.hash = `#/course/${c.id}`; } }, 'Continue'),
        el('a', { href: '#', onclick: (ev) => { ev.preventDefault(); open(c); } }, 'Settings'))));
  }

  const freshGrid = el('div', { class: 'grid' });
  for (const c of fresh) {
    freshGrid.append(el('div', { class: 'card' },
      el('h2', {}, c.title),
      el('p', {}, c.description),
      el('p', {}, `For: ${c.audience}`),
      el('p', {}, `${c.itemCount} items`),
      el('div', { class: 'actions' }, el('button', { class: 'primary', onclick: () => open(c) }, 'Start'))));
  }

  const page = el('div', { class: 'page' }, el('h1', {}, 'AI Tutor'));
  if (!courses.length) page.append(el('p', {}, 'No courses yet. Add one under courses/ and it will show up here.'));
  if (mine.length) page.append(el('h2', { class: 'section' }, 'My courses'), mineGrid);
  if (fresh.length) page.append(el('h2', { class: 'section' }, 'Start a new course'), freshGrid);
  page.append(setup);
  app.replaceChildren(page);
}

function showSetup(box, course) {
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
  } }, e ? 'Continue' : 'Start');
  box.replaceChildren(el('div', { class: 'setup' },
    el('strong', {}, course.title),
    el('label', {}, 'Pass mark (1-100)', passMark),
    el('label', {}, 'Engine', engine),
    el('label', {}, 'Model', model),
    go, err));
}

/* ---------- console ---------- */
async function showConsole(id) {
  let detail = await api(`/courses/${id}`);
  if (!detail.enrollment) { location.hash = '#/'; return; }
  activeConsole = id;
  let streaming = false;
  let lastTurn = 0;
  let sessionTotal = 0;

  const scroll = el('div', { class: 'scroll' });
  const input = el('textarea', { placeholder: 'Type your answer. Enter sends, Shift+Enter adds a line.' });
  const side = el('div', { class: 'side' });
  const bottom = () => { scroll.scrollTop = scroll.scrollHeight; };

  function addLine(cls, text) {
    const d = el('div', { class: `line ${cls}` }, text);
    scroll.append(d); bottom(); return d;
  }
  function addTutor(text) {
    const d = el('div', { class: 'tutor' });
    d.innerHTML = marked.parse(text);
    scroll.append(d); bottom(); return d;
  }

  function renderSide() {
    const { course, enrollment: en, gates, scores } = detail;
    const map = el('ul', { class: 'map' });
    for (const i of course.items) {
      const mark = gates[i.id] === 'passed' ? '✓' : i.id === en.position ? '●' : '○';
      const cls = gates[i.id] === 'passed' ? 'passed' : i.id === en.position ? 'current' : '';
      map.append(el('li', { class: cls }, `${mark} ${i.title}${i.kind === 'exam' ? ' (exam)' : ''}`));
    }
    const pm = el('input', { type: 'number', min: 1, max: 100, value: en.passMark });
    pm.addEventListener('change', async () => {
      try {
        await api(`/courses/${id}/settings`, 'PATCH', { passMark: Number(pm.value) });
        await refresh();
      } catch (x) { addLine('system', x.message); pm.value = detail.enrollment.passMark; }
    });
    const list = el('ul', { class: 'map' });
    for (const s of scores.slice(-5)) {
      list.append(el('li', { class: s.passed ? 'ok' : 'bad' }, `${s.passed ? '✓' : '✗'} ${s.assessmentId} (${s.kind}) ${s.total}/100`));
    }
    if (!scores.length) list.append(el('li', {}, 'no scores yet'));
    side.replaceChildren(
      el('a', { href: '#/' }, '← Courses'),
      el('h3', {}, course.title), map,
      el('h3', {}, 'Pass mark'), pm,
      el('h3', {}, 'Engine'), el('div', {}, `${en.engine} · ${en.model}`),
      el('h3', {}, 'Last scores'), list,
      el('h3', {}, 'Tokens'), el('div', {}, `last turn ${lastTurn} · session ${sessionTotal}`));
  }

  async function refresh() { detail = await api(`/courses/${id}`); renderSide(); }

  async function sendTurn(message) {
    streaming = true; input.disabled = true;
    if (message !== null) addLine('learner', '> ' + message);
    let tutorBox = null, raw = '';
    lastTurn = 0;
    try {
      const res = await fetch(`/api/courses/${id}/turn`, { method: 'POST', body: JSON.stringify({ message }) });
      if (res.status === 409) { addLine('system', 'The tutor is still answering. Wait a moment.'); return; }
      if (!res.ok) { addLine('system', (await res.json()).error); return; }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const chunks = buf.split('\n\n'); buf = chunks.pop();
        for (const c of chunks) {
          const e = JSON.parse(c.replace(/^data: /, ''));
          if (e.type === 'text') {
            raw += e.delta;
            if (!tutorBox) tutorBox = addTutor('');
            tutorBox.innerHTML = marked.parse(raw); bottom();
          } else if (e.type === 'tool') {
            tutorBox = null; raw = '';       // text after a tool call starts a new block
            addLine('tool', `· ${TOOL_LABELS[e.name] || e.name}`);
          } else if (e.type === 'usage') {
            lastTurn = e.input + e.output; sessionTotal += lastTurn;
          } else if (e.type === 'error') {
            addLine('system', e.message);
          }
        }
      }
    } catch (x) {
      addLine('system', x.message);
    } finally {
      streaming = false; input.disabled = false; input.focus();
      await refresh();
    }
  }

  input.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || streaming) return;
    ev.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    sendTurn(text);
  });

  for (const m of detail.messages) {
    if (m.role === 'tutor') addTutor(m.text);
    else addLine(m.role, m.role === 'learner' ? '> ' + m.text : m.text);
  }
  app.replaceChildren(el('div', { class: 'console' },
    el('div', { class: 'main' }, scroll, el('div', { class: 'inputbar' }, input)), side));
  renderSide();
  if (!detail.messages.length) sendTurn(null);
}

/* ---------- router ---------- */
// the console owns a running AI session: stop it whenever the learner leaves
let activeConsole = null;
window.addEventListener('pagehide', () => {
  if (activeConsole) navigator.sendBeacon(`/api/courses/${activeConsole}/stop`);
});

async function route() {
  if (activeConsole) {
    const id = activeConsole;
    activeConsole = null;
    try { await api(`/courses/${id}/stop`, 'POST'); } catch { /* the page still has to move on */ }
  }
  const m = location.hash.match(/^#\/course\/([\w-]+)$/);
  try { await (m ? showConsole(m[1]) : showDashboard()); }
  catch (x) { app.replaceChildren(el('div', { class: 'page error' }, x.message)); }
}
window.addEventListener('hashchange', route);
route();
