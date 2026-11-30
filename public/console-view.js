/* ---------- console ---------- */
// keep the tutor's single line breaks (e.g. A/B/C/D options on separate lines)
marked.use({ breaks: true });
const TOOL_LABELS = {
  publish_rubric: 'grading criteria shown', record_grade: 'grade recorded', correct_grade: 'grade corrected',
  advance: 'progress checked', save_checkpoint: 'progress saved', note_learner: 'note saved', read_course: 'course material read',
};

// passed | current | open for every item. Ungated lessons count as passed once the learner moved past them.
function itemStates({ course, enrollment, gates }) {
  const at = course.items.findIndex((i) => i.id === enrollment.position);
  const out = {};
  course.items.forEach((i, n) => {
    if (i.id === enrollment.position) out[i.id] = 'current';
    else if (i.gated ? gates[i.id] === 'passed' : (at === -1 || n < at)) out[i.id] = 'passed';
    else out[i.id] = 'open';
  });
  return out;
}

function stepText({ course, enrollment }) {
  const lessons = course.items.filter((i) => i.kind === 'lesson');
  const cur = course.items.find((i) => i.id === enrollment.position);
  if (!cur) return 'Completed';
  const week = cur.title.match(/^Week (\d+)/);
  if (week && lessons.every((l) => /^Week \d+/.test(l.title))) return `Week ${week[1]} of ${lessons.length}`;
  return `Step ${course.items.indexOf(cur) + 1} of ${course.items.length}`;
}

function hereText({ course, enrollment }) {
  const cur = course.items.find((i) => i.id === enrollment.position);
  return cur ? cur.title.replace(': ', ' · ') : 'Course completed';
}

const STAGES = [['learn', 'Learn'], ['exercise', 'Exercise'], ['graded', 'Graded'], ['passed', 'Passed']];

function stageNote({ stage, enrollment }) {
  if (stage.name === 'exercise') return `${stage.kind === 'assessment' ? 'Assessment' : 'Practice'} · waiting for your answer`;
  if (stage.name === 'graded') {
    if (stage.kind === 'practice') return `Practice scored ${stage.score}/100`;
    return `${stage.score}/100 · need ${enrollment.passMark}`;
  }
  if (stage.name === 'passed') return 'Passed · ready to move on';
  return '';
}

function stageStepper(detail) {
  const { stage } = detail;
  if (!stage) return el('div', { class: 'stepper' });
  const at = STAGES.findIndex(([k]) => k === stage.name);
  const steps = el('ol', { class: 'steps' }, ...STAGES.map(([k, label], n) =>
    el('li', { class: n < at ? 'done' : n === at ? 'now' : '' }, label)));
  const note = stageNote(detail);
  return el('div', { class: 'stepper' }, steps,
    note && el('span', { class: 'stage-note' }, note),
    stage.attempt > 1 && el('span', { class: 'attempt' }, `Attempt ${stage.attempt}`));
}

function segmentedBar(detail) {
  const state = itemStates(detail);
  const bar = el('div', { class: 'segbar' });
  for (const m of detail.course.modules) {
    const items = detail.course.items.filter((i) => i.moduleId === m.id);
    const done = items.filter((i) => state[i.id] === 'passed').length;
    const seg = el('div', { class: 'seg' }, ...items.map((i) => el('span', { class: `cell ${state[i.id]}` })));
    seg.style.flexGrow = items.length;
    seg.addEventListener('mouseenter', () => showTip(seg, `${m.title} · ${done}/${items.length}`));
    seg.addEventListener('mouseleave', hideTip);
    bar.append(seg);
  }
  return bar;
}

function compact(n) { return n < 1000 ? String(n) : `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`; }

function showTip(target, text) {
  hideTip();
  const tip = el('div', { class: 'tip', id: 'tip' }, text);
  document.body.append(tip);
  const r = target.getBoundingClientRect();
  tip.style.top = r.bottom + 8 + 'px';
  tip.style.left = Math.min(Math.max(8, r.left + r.width / 2 - tip.offsetWidth / 2), innerWidth - tip.offsetWidth - 8) + 'px';
}
function hideTip() { document.getElementById('tip')?.remove(); }

function lineEl(cls, text) { return el('div', { class: `line ${cls}`, dir: 'auto' }, text); }
// a tutor message: Aura beside the text; setTutorText swaps the text while it streams
function tutorEl(text, mood = 'teaching') {
  const d = el('div', { class: 'tutor has-aura' }, aura(mood, 30), el('div', { class: 'tutor-body' }));
  d.raw = text;
  setTutorText(d, text);
  return d;
}
function setTutorText(d, raw) {
  const body = d.querySelector('.tutor-body');
  body.innerHTML = marked.parse(splitChoices(raw).text);
  autoDir(body);
}
// the avatars of a finished reply go back to teaching
const settleAura = (root) => { for (const i of root.querySelectorAll('.aura-thinking, .aura-evaluating')) setAura(i, 'teaching'); };
function messageEl(m) {
  return m.role === 'tutor' ? tutorEl(m.text) : lineEl(m.role, m.role === 'learner' ? '> ' + m.text : m.text);
}

// the read-only record of a passed lesson
function recordView(data, back) {
  const section = (title, ...kids) => el('section', { class: 'rec-section' }, el('h3', {}, title), ...kids);
  const parts = [el('div', { class: 'rec-head' },
    el('h2', {}, data.item.title.replace(': ', ' · ')),
    data.item.kind === 'exam' && chip('Exam'),
    el('button', { onclick: back }, 'Back to the current lesson'))];
  if (data.recap) parts.push(el('div', { class: 'rec-recap' }, el('strong', {}, 'Recap'), el('p', {}, data.recap)));
  if (data.keyTerms.length) parts.push(section('Key terms', el('div', { class: 'chips' }, ...data.keyTerms.map((t) => chip(t)))));
  if (data.grades.length) {
    parts.push(section('Grades', ...data.grades.map((g) => el('div', { class: 'rec-grade' },
      el('div', { class: 'rec-grade-head' },
        el('strong', {}, `Attempt ${g.attempt}`), el('span', { class: 'kind-tag' }, g.kind),
        el('span', { class: g.passed ? 'ok' : 'bad' }, `${g.total}/100 · ${g.passed ? 'passed' : 'not passed'}`),
        g.critical && el('span', { class: 'bad' }, 'critical misunderstanding')),
      el('table', { class: 'rec-table' }, ...g.items.map((i) => el('tr', {},
        el('td', {}, i.name),
        el('td', { class: 'num' }, `${i.earned}/${i.max}`),
        el('td', {}, ...(i.deductions.length ? i.deductions.map((d) => el('div', {}, `−${d.points} ${d.reason}`)) : [el('span', { class: 'muted' }, '—')]))))),
      g.correctionReason && el('div', { class: 'muted' }, `Corrected: ${g.correctionReason}`)))));
  }
  parts.push(section('Conversation', el('div', { class: 'rec-chat' },
    ...(data.messages.length ? data.messages.map(messageEl) : [el('div', { class: 'muted' }, 'No messages.')]))));
  return parts;
}

let choiceKeys = null;

async function showConsole(id, startItem = null) {
  let detail = await api(`/enrollments/${id}`);
  if (detail.removed) {      // an old link to a run of a course deleted forever
    app.replaceChildren(shell('my', await api('/courses'), [el('div', { class: 'empty' }, aura('thinking', 56), el('h2', {}, 'This course was removed'),
      el('p', { class: 'muted' }, `${detail.removed.title} was deleted. Your progress is still on My courses.`), el('button', { class: 'primary', onclick: () => { location.hash = '#/my'; } }, 'Go to My courses'))]));
    return;
  }
  // lessons with a steps file are played by the player (public/player-view.js); the others keep the AI-led chat
  let ps = await api(`/enrollments/${id}/player`);
  if (ps.mode !== 'steps') ps = null;
  let pane = null;
  activeConsole = id;
  let streaming = false;

  const scroll = el('div', { class: 'scroll' });
  const input = el('textarea', { rows: 1, placeholder: ps ? 'Ask about this step… (Ctrl+Enter sends)' : 'Type your answer. Enter adds a line, Ctrl+Enter sends.' });
  const draftKey = `ai-tutor.draft.${id}`;
  const expandBtn = el('button', { class: 'expand-btn', title: 'Open a larger editor', ariaLabel: 'Open a larger editor', onclick: () => openEditor() }, '⤢');
  let syncEditor = () => {};
  document.querySelector('.editor-overlay')?.remove();
  const side = el('div', { class: 'side' });
  const top = el('header', { class: 'topbar' });
  const bottom = () => { scroll.scrollTop = scroll.scrollHeight; };

  // pill buttons under the latest tutor message; any send removes them
  function renderChoices() {
    scroll.querySelector('.choices')?.remove();
    const last = scroll.lastElementChild;
    if (!last || !last.classList.contains('tutor')) return;
    const { choices } = splitChoices(last.raw ?? '');
    if (!choices.length) return;
    scroll.append(el('div', { class: 'choices' }, ...choices.map((c, n) =>
      el('button', { class: 'choice', disabled: streaming, title: `Alt+${n + 1}`, onclick: () => pick(c) }, c))));
    bottom();
  }
  // a choice ending with "…" needs a reason: put it in the input for the learner to finish instead of sending
  function pick(text) {
    if (streaming) return;
    const fill = text.match(/^(.*?)\s*(…|\.\.\.)$/);
    if (!fill) return sendTurn(text);
    input.value = fill[1] + ' — because ';
    autosize(); saveDraft(); input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  if (choiceKeys) document.removeEventListener('keydown', choiceKeys);
  choiceKeys = (ev) => {
    const n = ev.altKey && /^Digit[1-4]$/.test(ev.code) ? Number(ev.code.slice(5)) - 1 : -1;
    const btn = n >= 0 && scroll.isConnected && scroll.querySelectorAll('.choice')[n];
    if (btn && !btn.disabled) { ev.preventDefault(); btn.click(); }
  };
  document.addEventListener('keydown', choiceKeys);

  function addLine(cls, text) {
    const d = lineEl(cls, text);
    scroll.append(d); bottom(); return d;
  }
  function addTutor(text, mood) {
    const d = tutorEl(text, mood);
    scroll.append(d); bottom(); return d;
  }

  function renderSide() {
    const { course } = detail;
    const state = itemStates(detail);
    const map = el('ul', { class: 'map' });
    const rail = el('div', { class: 'rail-map' });
    let lastModule = null;
    for (const i of course.items) {
      const st = state[i.id];
      const mark = st === 'passed' ? '✓' : st === 'current' ? '●' : '○';
      const label = [el('span', { class: 'mark' }, mark), `${i.title}${i.kind === 'exam' ? ' (exam)' : ''}`];
      // passed items open their read-only record, the current one goes back to the chat
      const href = st === 'passed' ? `#/run/${id}/item/${i.id}` : st === 'current' ? `#/run/${id}` : null;
      const viewing = viewItem === i.id || (st === 'current' && viewItem === null);
      map.append(el('li', { class: `${st}${viewing ? ' viewing' : ''}` }, href ? el('a', { href }, ...label) : el('span', { class: 'row' }, ...label)));
      // the thin rail: one marker per item, a gap between modules
      const cls = `rail-item ${st}${viewing ? ' viewing' : ''}${lastModule !== null && i.moduleId !== lastModule ? ' new-module' : ''}`;
      const tip = i.title.replace(': ', ' · ');
      rail.append(href ? el('a', { class: cls, href, title: tip }, mark) : el('span', { class: cls, title: tip }, mark));
      lastModule = i.moduleId;
    }

    side.replaceChildren(
      sidebarHead(el('a', { class: 'back', href: '#/my', title: 'My courses' }, el('span', {}, '←'), el('span', { class: 'back-label' }, ' My courses'))),
      el('h3', {}, 'Course map'), map, rail, ...laterList(), el('div', { class: 'sb-bottom' }, creditMeter('side')));
    renderTop();
  }

  // questions the tutor parked ("Later"): a list in the sidebar, an icon with a count in the thin rail
  function laterList() {
    if (!ps) return [];
    const title = (itemId) => course_item(itemId)?.title.replace(': ', ' · ') ?? '';
    const list = el('ul', { class: 'later' }, ...(ps.later.length
      ? ps.later.map((q) => el('li', {}, el('div', {}, q.text), el('div', { class: 'muted later-from' }, title(q.itemId))))
      : [el('li', { class: 'muted' }, 'Nothing saved yet')]));
    const railIcon = el('div', { class: 'rail-later', title: ps.later.length ? `Saved for later: ${ps.later.map((q) => q.text).join(' | ')}` : 'Saved for later: nothing yet' },
      icon('review', 18), ps.later.length ? el('span', { class: 'badge' }, String(ps.later.length)) : null);
    return [el('h3', { class: 'later-h' }, 'Saved for later'), list, railIcon];
  }
  const course_item = (itemId) => detail.course.items.find((i) => i.id === itemId);

  // header for steps mode: where the learner is in the lesson, and the gate
  function playerStepper() {
    const gate = ps.gate === 'passed' ? 'Assessment passed' : ps.gate === 'open' ? `Must pass · need ${detail.enrollment.passMark}` : '';
    return el('div', { class: 'stepper' },
      el('strong', { class: 'step-count' }, `Step ${ps.index + 1} of ${ps.steps.length}`),
      gate && el('span', { class: `stage-note gate ${ps.gate}` }, gate));
  }

  function renderTop() {
    const { course, gates } = detail;
    closeScores();
    const passed = Object.values(gates).filter((g) => g === 'passed').length;
    const gated = Object.keys(gates).length;
    const pct = gated ? Math.round((passed / gated) * 100) : 0;
    top.replaceChildren(
      el('span', { class: 'top-icon' }, course.icon),
      el('strong', { class: 'top-title' }, course.title),
      segmentedBar(detail),
      el('span', { class: 'top-stat' }, `${pct}% · ${stepText(detail)}`),
      el('div', { class: 'top-sub' },
        el('span', { class: 'here' }, el('span', { class: 'pin', title: 'You are here' }, icon('target', 14)), el('strong', { title: hereText(detail) }, hereText(detail))),
        ps ? playerStepper() : stageStepper(detail),
        topTools()));
    top.style.setProperty('--course', course.color);
  }

  // header chips: settings, credits, last scores
  function topTools() {
    const { course, enrollment: en, scores } = detail;
    const settings = el('button', { class: 'tool-chip', title: 'Change the pass mark for this course',
      onclick: () => showSetup({ ...course, enrollment: en }) }, `Pass mark ${en.passMark} ✎`);
    const sc = el('button', { class: 'tool-chip', title: 'Your latest scores', 'aria-haspopup': 'true',
      onclick: (ev) => { ev.stopPropagation(); if (document.getElementById('scores-pop')) closeScores(); else openScores(sc); } },
      `Scores ${scores.length}`);
    const rate = el('span', { class: 'rate', title: 'Rate this course' }, starPicker(course.rating.mine, async (n) => {
      course.rating = await api(`/courses/${course.id}/rating`, 'POST', { stars: n });
      renderTop();
    }));
    const note = el('button', { class: 'tool-chip', title: 'Leave a comment about this lesson for the course author', onclick: openComment }, '💬 Comment');
    const review = detail.reviewCount > 0 && el('button', { class: 'tool-chip', title: 'Go over the questions you got wrong', onclick: () => { location.hash = `#/review/${id}`; } }, icon('review', 14), ` Review mistakes (${detail.reviewCount})`);
    const cert = detail.enrollment.position === 'completed' && el('button', { class: 'tool-chip', title: 'Your certificate and strong points', onclick: () => { location.hash = `#/certificate/${id}`; } }, icon('mastery', 14), ' Certificate');
    const study = el('button', { class: 'tool-chip', title: 'Every time you studied this course', 'aria-haspopup': 'true',
      onclick: (ev) => { ev.stopPropagation(); if (document.getElementById('scores-pop')) closeScores(); else openStudy(study); } },
      icon('progress', 14), ' Study time');
    return el('div', { class: 'top-tools' }, cert, review, note, rate, settings, study, sc);
  }

  // a note on the lesson (and step) on screen; the author reads it in the course insights
  function openComment() {
    const itemId = viewItem ?? detail.enrollment.position;
    const item = course_item(itemId);
    if (!item) return;
    const stepId = viewItem === null ? ps?.current?.id ?? null : null;
    const where = `${item.title.replace(': ', ' · ')}${stepId ? ` · step ${ps.index + 1}` : ''}`;
    const text = el('textarea', { rows: 4, placeholder: 'What worked, what confused you, what is missing…' });
    const err = el('div', { class: 'error' });
    const close = openModal(el('div', { class: 'setup' },
      el('h2', {}, 'Comment'), el('p', { class: 'muted' }, `About: ${where}`), text, err,
      el('div', { class: 'modal-actions' },
        el('button', { onclick: () => close() }, 'Cancel'),
        el('button', { class: 'primary', onclick: async () => {
          try { await api(`/enrollments/${id}/comments`, 'POST', { itemId, stepId, text: text.value }); close(); }
          catch (x) { err.textContent = x.message; }
        } }, 'Send'))));
    text.focus();
  }

  function openScores(anchor) {
    const list = el('ul', { class: 'scores' });
    for (const s of detail.scores.slice(-5)) {
      const title = detail.course.items.find((i) => i.id === s.gateId)?.title ?? s.gateId;
      list.append(el('li', {}, el('span', { class: s.passed ? 'ok' : 'bad' }, s.passed ? '✓' : '✗'),
        el('span', { class: 'score-name' }, `${title.replace(': ', ' · ')} — attempt ${s.attempt}`,
          s.kind === 'practice' && el('span', { class: 'kind-tag' }, 'practice')),
        el('strong', {}, `${s.total}/100`)));
    }
    if (!detail.scores.length) list.append(el('li', { class: 'muted' }, 'No scores yet'));
    showPop(anchor, el('div', { class: 'pop', id: 'scores-pop' }, el('h3', {}, 'Latest scores'), list));
  }

  // "My study time": totals and every study period of this course, fetched when opened
  async function openStudy(anchor) {
    const pop = el('div', { class: 'pop study', id: 'scores-pop' }, el('h3', {}, 'My study time'), el('p', { class: 'muted' }, 'Loading…'));
    showPop(anchor, pop);
    try {
      const { periods, total } = await api(`/enrollments/${id}/study-time`);
      pop.replaceChildren(el('h3', {}, 'My study time'), studyTotalsRow(periods, total), studyList(periods));
    } catch (x) { pop.replaceChildren(el('h3', {}, 'My study time'), el('p', { class: 'error' }, x.message)); }
  }

  function showPop(anchor, pop) {
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = r.bottom + 6 + 'px';
    pop.style.left = Math.min(Math.max(8, r.right - pop.offsetWidth), innerWidth - pop.offsetWidth - 8) + 'px';
    setTimeout(() => { document.addEventListener('click', onOutside); document.addEventListener('keydown', onEsc); });
  }
  function onOutside(ev) { if (!ev.target.closest('#scores-pop')) closeScores(); }
  function onEsc(ev) { if (ev.key === 'Escape') closeScores(); }
  function closeScores() {
    document.getElementById('scores-pop')?.remove();
    document.removeEventListener('click', onOutside);
    document.removeEventListener('keydown', onEsc);
  }

  // The unsent answer survives leaving the console (which stops the AI session) and page reloads.
  function saveDraft() {
    try {
      if (input.value) localStorage.setItem(draftKey, input.value); else localStorage.removeItem(draftKey);
    } catch { /* no storage: the draft just won't persist */ }
  }
  const editorKey = `ai-tutor.editor.${id}`;
  function setEditorOpen(open) {
    try { if (open) localStorage.setItem(editorKey, '1'); else localStorage.removeItem(editorKey); } catch { /* no storage */ }
  }
  function editorWasOpen() {
    try { return localStorage.getItem(editorKey) === '1'; } catch { return false; }
  }
  function loadDraft() {
    try { return localStorage.getItem(draftKey) || ''; } catch { return ''; }
  }
  function autosize() {
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 2 + 'px';   // CSS max-height caps it at about 8 lines, then it scrolls
  }
  function takeText() {
    const text = input.value.trim();
    if (!text || streaming) return null;
    input.value = ''; autosize(); saveDraft();
    return text;
  }

  // notepad-like popup sharing its text with the bottom input
  // the bar between the task and the answer: drag it (or use the arrow keys) to share the width; the share is remembered
  const SPLIT_KEY = 'ai-tutor.editor-split';
  function splitter(left) {
    const clamp = (v) => Math.min(75, Math.max(20, v));
    const set = (v) => {
      v = clamp(v);
      left.style.flexBasis = v + '%';
      bar.setAttribute('aria-valuenow', String(Math.round(v)));
      try { localStorage.setItem(SPLIT_KEY, String(v)); } catch { /* no storage */ }
    };
    const bar = el('div', { class: 'editor-split', role: 'separator', tabIndex: 0, ariaOrientation: 'vertical', ariaLabel: 'Resize the task and the answer', title: 'Drag to resize' });
    bar.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      const box = bar.parentElement.getBoundingClientRect();
      const move = (ev) => set((ev.clientX - box.left) / box.width * 100);
      const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.classList.remove('dragging'); };
      bar.classList.add('dragging');
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
    });
    bar.addEventListener('keydown', (e) => {
      const now = parseFloat(left.style.flexBasis) || 42;
      if (e.key === 'ArrowLeft') { e.preventDefault(); set(now - 5); }
      if (e.key === 'ArrowRight') { e.preventDefault(); set(now + 5); }
    });
    let saved = null;
    try { saved = parseFloat(localStorage.getItem(SPLIT_KEY)); } catch { /* no storage */ }
    if (saved) left.style.flexBasis = clamp(saved) + '%';
    return bar;
  }

  function openEditor(opts = {}) {
    setEditorOpen(true);
    const area = el('textarea', { class: 'editor-area', spellcheck: false, placeholder: ps && !opts.question ? 'Ask about this step here. Enter adds a line.' : 'Write your answer here. Enter adds a line.' });
    // the lesson's "Write answer" editor keeps its own draft, apart from the ask bar
    const ownKey = opts.question ? `${draftKey}.${opts.draft || 'answer'}` : null;
    area.value = ownKey ? (() => { try { return localStorage.getItem(ownKey) || ''; } catch { return ''; } })() : input.value;
    const count = el('span', { class: 'editor-count' });
    const sendBtn = el('button', { class: 'primary', onclick: send }, 'Send', el('span', { class: 'hint' }, 'Ctrl+Enter'));
    const item = detail.course.items.find((i) => i.id === detail.enrollment.position);
    const lastTutor = [...scroll.querySelectorAll('.tutor')].pop();
    const question = opts.question
      ? el('div', { class: 'editor-question tall' }, el('div', { class: 'editor-question-label' }, opts.label || 'Tutor asked'), el('div', { class: 'tutor' }, opts.question))
      : lastTutor && lastTutor.textContent.trim()
      ? el('div', { class: 'editor-question' }, el('div', { class: 'editor-question-label' }, 'Tutor asked'), el('div', { class: 'tutor', innerHTML: lastTutor.querySelector('.tutor-body')?.innerHTML ?? lastTutor.innerHTML }))
      : null;
    const overlay = el('div', { class: 'editor-overlay' },
      el('div', { class: 'editor', role: 'dialog', ariaLabel: 'Your answer' },
        el('div', { class: 'editor-head' }, el('h2', {}, 'Your answer'), item && el('span', { class: 'muted' }, item.title.replace(': ', ' · '))),
        // a task (Write answer) sits left of the answer, so both stay readable; a tutor's question stays above it
        el('div', { class: `editor-body${opts.question ? ' split' : ''}` }, question, opts.question && splitter(question), area),
        el('div', { class: 'editor-foot' }, count,
          el('button', { onclick: () => close(true) }, ps ? 'Back to the lesson' : 'Back to chat'), sendBtn)));
    function refreshCount() {
      const words = area.value.split(/\s+/).filter(Boolean).length;
      const lines = area.value ? area.value.split('\n').length : 0;
      count.textContent = `${words} ${words === 1 ? 'word' : 'words'} · ${lines} ${lines === 1 ? 'line' : 'lines'}`;
    }
    function send() {
      let text;
      if (ownKey) {
        text = area.value.trim();
        if (!text || streaming) return;
        try { localStorage.removeItem(ownKey); } catch { /* no storage */ }
      } else {
        input.value = area.value;
        text = takeText();
        if (text === null) return;
      }
      close(true);
      (opts.onSend ?? sendTurn)(text);
    }
    // byUser=false when leaving the console: the editor reopens on return
    function close(byUser) {
      if (byUser) setEditorOpen(false);
      syncEditor = () => {};
      removeEventListener('hashchange', leave);
      overlay.remove();
      if (!streaming) input.focus();
    }
    syncEditor = () => { sendBtn.disabled = streaming; };
    area.addEventListener('input', () => {
      if (ownKey) { try { if (area.value) localStorage.setItem(ownKey, area.value); else localStorage.removeItem(ownKey); } catch { /* no storage */ } }
      else { input.value = area.value; autosize(); saveDraft(); }
      refreshCount();
    });
    area.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); close(true); }
      else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); send(); }
      else if (ev.key === 'Tab' && !ev.shiftKey) { ev.preventDefault(); document.execCommand('insertText', false, '  '); }
    });
    overlay.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(true); });
    function leave() { close(false); }
    addEventListener('hashchange', leave);
    syncEditor();
    refreshCount();
    document.body.append(overlay);
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }

  async function refresh() {
    const before = detail.enrollment.position;
    detail = await api(`/enrollments/${id}`);
    // the learner moved to another lesson: the chat now shows that lesson only
    if (ps) return renderSide();
    if (detail.enrollment.position !== before) {
      scroll.replaceChildren();
      for (const m of detail.messages) scroll.append(messageEl(m));
      bottom();
    }
    if (!streaming) renderChoices();
    renderSide();
  }

  // chat for the current lesson, or a read-only record; the AI session is untouched either way
  let viewItem = null, viewToken = 0;
  const record = el('div', { class: 'record', hidden: true });
  const chat = el('div', { class: 'chatpane' });
  async function showView(itemId) {
    viewItem = itemId;
    const token = ++viewToken;
    if (itemId === null) {
      record.hidden = true; chat.hidden = false;
      renderSide();
      if (!ps && !scroll.childElementCount && !streaming) sendTurn(null);
      return;
    }
    let data;
    try { data = await api(`/enrollments/${id}/items/${encodeURIComponent(itemId)}`); }
    catch (x) { data = null; record.replaceChildren(el('div', { class: 'error' }, x.message)); }
    if (token !== viewToken) return;
    if (data) record.replaceChildren(...recordView(data, () => { location.hash = `#/run/${id}`; }));
    chat.hidden = true; record.hidden = false; record.scrollTop = 0;
    renderSide();
  }
  consoleView = showView;

  async function sendTurn(message) {
    streaming = true; input.disabled = true; syncEditor();
    scroll.querySelector('.choices')?.remove();
    if (message !== null) addLine('learner', '> ' + message);
    let tutorBox = null, raw = '';
    const status = auraStatus('thinking', 'Thinking…');
    scroll.append(status); bottom();
    try {
      const res = await fetch(`/api/enrollments/${id}/turn`, { method: 'POST', body: JSON.stringify({ message }) });
      if (res.status === 409) { addLine('system', 'The tutor is still answering. Wait a moment.'); return; }
      if (!res.ok) { addLine('system', errText((await res.json()).error)); return; }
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
            status.remove();
            if (!tutorBox) tutorBox = addTutor('', 'thinking');
            tutorBox.raw = raw;
            setTutorText(tutorBox, raw); bottom();
          } else if (e.type === 'tool') {
            tutorBox = null; raw = '';       // text after a tool call starts a new block
            addLine('tool', `· ${TOOL_LABELS[e.name] || e.name}`);
          } else if (e.type === 'error') {
            addLine('system', e.message);
          }
        }
      }
    } catch (x) {
      addLine('system', x.message);
    } finally {
      status.remove(); settleAura(scroll);
      streaming = false; input.disabled = false; syncEditor();
      if (!document.querySelector('.editor-overlay')) input.focus();
      await refresh();
      refreshCredits();
    }
  }

  const submitBar = () => {
    if (streaming) return;
    if (ps) { if (!pane.canAsk()) return; const text = takeText(); if (text !== null) pane.ask(text); return; }
    const text = takeText();
    if (text !== null) sendTurn(text);
  };
  // Enter adds a line; Ctrl/Cmd+Enter (or the Send button) sends
  input.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || !(ev.ctrlKey || ev.metaKey)) return;
    ev.preventDefault();
    submitBar();
  });
  const barSend = () => el('button', { class: 'primary', title: 'Ctrl+Enter', onclick: submitBar }, 'Send');
  input.addEventListener('input', () => { autosize(); saveDraft(); });
  input.value = loadDraft();

  if (ps) {
    pane = playerPane({
      id, scroll, getDetail: () => detail, openEditor, focusBar: () => input.focus(),
      setBusy: (b) => {
        streaming = b; input.disabled = b; syncEditor();
        if (!b && !document.querySelector('.editor-overlay')) input.focus();
      },
      onState: (s) => { ps = s; },
      refreshDetail: async () => { detail = await api(`/enrollments/${id}`); renderSide(); },
      reload: () => showConsole(id),
    }, ps);
    chat.append(scroll, el('div', { class: 'inputbar' }, input,
      el('button', { class: 'expand-btn', title: 'Open a larger editor', ariaLabel: 'Open a larger editor', onclick: () => openEditor({ onSend: pane.ask }) }, '⤢'), barSend()));
  } else {
    for (const m of detail.messages) scroll.append(messageEl(m));
    chat.append(scroll, el('div', { class: 'inputbar' }, input, expandBtn, barSend()));
  }
  app.replaceChildren(layout(side,
    el('div', { class: 'console' }, top, el('div', { class: 'main' }, chat, record))));
  root.classList.add('in-console');
  autosize();
  renderSide();
  if (!ps) renderChoices();
  bottom();
  // time on screen goes to the lesson on show (a record, else the current lesson) and the player's current step
  if (stopTracking) stopTracking();
  stopTracking = trackActive(id, () => {
    const itemId = viewItem ?? detail.enrollment.position;
    return itemId === 'completed' ? null : { itemId, stepId: viewItem === null ? ps?.current?.id ?? null : null };
  });
  if (startItem !== null) await showView(startItem);
  else if (ps) { if (editorWasOpen()) pane.openAnswerEditor(); }
  else if (!detail.messages.length) sendTurn(null);
  else if (editorWasOpen()) openEditor();
}

