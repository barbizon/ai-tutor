/* ---------- syllabus player: lessons with a steps file ---------- */
// The app plays the written steps; the AI only answers inside short threads attached to a step.

const NOTICES = {
  busy: 'The tutor is still answering. Wait a moment.',
  'step-not-done': 'Finish this step first.',
  'gate-open': 'Pass the assessment first.',
  'already-answered': 'You already answered this one.',
  'already-passed': 'This step is already passed.',
  'variant-needed': 'Get a new scenario first.',
  'no-variant-needed': 'A new scenario is not needed.',
  'nothing-to-answer': 'There is nothing to answer here.',
};
const noticeText = (code) => NOTICES[code] || errText(code);
const THREAD_LABELS = { grade: 'Grading', ask: 'Question for the tutor', explain: 'Explained differently', reason: 'Your reason', variant: 'New scenario' };
const TYPE_LABELS = { explain: 'Explanation', example: 'Example', choice: 'Question', short: 'Question', open: 'Task' };
const PLAYER_TOOLS = { record_grade: 'grade recorded', publish_rubric: 'grading criteria shown', park_question: 'saved for later', log_correction: 'correction noted for the author' };

function mdBlock(text, cls = 'tutor') {
  return autoDir(el('div', { class: cls, innerHTML: marked.parse(text || '') }));
}

// the one-line summary shown for a finished step
function doneRow(s, taskLink) {
  const r = s.result;
  let mark = '✓', cls = 'ok', note = '';
  if (s.type === 'choice' || s.type === 'short') { if (r && !r.correct) { mark = '✗'; cls = 'bad'; } note = r ? (r.correct ? 'correct' : 'wrong') : ''; }
  if (s.type === 'open' && r) { mark = r.passed ? '✓' : '✗'; cls = r.passed ? 'ok' : 'bad'; note = triesText(r); }
  return el('div', { class: 'done-row' }, el('span', { class: cls }, mark), el('span', { class: 'done-title' }, s.title || TYPE_LABELS[s.type]), note && el('span', { class: 'done-note' }, note),
    s.type === 'open' && r && !r.passed && taskLink && el('a', { class: 'done-link', href: taskLink(s), title: 'Answer this task again; the best grade counts' }, 'Try again'));
}

// "25 → 87 · best 87/100", or "87/100" after one try
function triesText(r) {
  return r.tries?.length > 1 ? `${r.tries.join(' → ')} · best ${r.total}/100` : `${r.total}/100`;
}

// h: { id, scroll, getDetail, setBusy(bool), openEditor(opts), onState(state), reload(), refreshDetail() }
function playerPane(h, initial) {
  let state = initial;
  let busy = false;
  let live = null;            // the thread being streamed: { tid, mode, learner, el }
  let notice = '';
  const away = new Set();     // threads the learner stepped out of with "Back to the lesson"
  let finished = null;
  let retrying = false;       // the learner pressed Try again on a wrong check: show it unanswered
  const shown = new Set();    // finished steps opened to show the learner's answer        // set when the lesson was completed by a stream: the card stays, a Continue button appears
  const scroll = h.scroll;
  scroll.classList.add('player');

  const setNotice = (code) => { notice = noticeText(code); };

  async function load() {
    state = await api(`/enrollments/${h.id}/player`);
    h.onState(state);
  }

  // ---- calls ----
  async function post(path, body) {
    notice = '';
    try { return await api(`/enrollments/${h.id}/player/${path}`, 'POST', body ?? {}); }
    catch (x) { setNotice(x.message); return null; }
  }
  async function next() {
    if (busy) return;
    const s = await post('next');
    // the lesson ended on Finish lesson: the same Lesson complete card, with the Week review
    if (s?.advancedFrom) { finished = { el: el('div'), from: s.advancedFrom }; h.refreshDetail(); return render(); }
    if (s) { state = s; h.onState(state); h.refreshDetail(); }
    render();
  }
  async function skip() {
    if (busy) return;
    const s = await post('skip');
    if (s?.advancedFrom) return h.reload();
    if (s) { state = s; h.onState(state); h.refreshDetail(); }
    render();
  }
  async function knowTerm(term) {
    if (busy) return;
    const s = await post('known', { term });
    if (s) { state = s; h.onState(state); }
    render();
  }
  async function check(answer) {
    if (busy || !answer.trim()) return;
    notice = '';
    retrying = false;
    try {
      const res = await fetch(`/api/enrollments/${h.id}/player/answer`, { method: 'POST', body: JSON.stringify({ answer }) });
      const data = await res.json();
      if (!res.ok) setNotice(data.error);
    } catch (x) { notice = x.message; }
    await load(); h.refreshDetail(); render();
  }

  // SSE: grade (open answer), threads and the new-scenario call
  async function stream(path, body, meta) {
    if (busy) return;
    notice = '';
    busy = true; h.setBusy(true);
    live = { tid: meta.tid ?? null, mode: meta.mode, learner: meta.learner ?? null, el: el('div', { class: 'live' }), box: null, raw: '' };
    if (live.learner) live.el.append(learnerBubble(live.learner));
    live.mood = meta.mode === 'grade' ? 'evaluating' : 'thinking';
    live.status = auraStatus(live.mood, live.mood === 'evaluating' ? 'Checking your answer…' : 'Thinking…');
    live.el.append(live.status);
    let advanced = null;
    render();
    try {
      const res = await fetch(`/api/enrollments/${h.id}/player/${path}`, { method: 'POST', body: JSON.stringify(body) });
      if (!res.ok) { setNotice((await res.json()).error); }
      else {
        const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const chunks = buf.split('\n\n'); buf = chunks.pop();
          for (const c of chunks) {
            const e = JSON.parse(c.replace(/^data: /, ''));
            if (e.type === 'thread') live.tid = e.id;
            else if (e.type === 'text') {
              live.raw += e.delta;
              live.status?.remove();
              if (!live.box) { live.box = tutorEl('', live.mood); live.el.append(live.box); }
              setTutorText(live.box, live.raw);
              scroll.scrollTop = scroll.scrollHeight;
            } else if (e.type === 'tool') {
              live.box = null; live.raw = '';
              live.el.append(lineEl('tool', `· ${PLAYER_TOOLS[e.name] || TOOL_LABELS[e.name] || e.name}`));
            } else if (e.type === 'error') live.el.append(lineEl('system', e.message));
            else if (e.type === 'advanced') advanced = e;
          }
        }
      }
    } catch (x) { notice = x.message; }
    busy = false; h.setBusy(false);
    refreshCredits();
    live.status?.remove();
    settleAura(live.el);
    if (advanced) {
      // keep what the learner is reading; the next lesson opens on Continue
      finished = { el: live.el, from: advanced.from };
      live = null;
      h.refreshDetail();
      render();
      return;
    }
    live = null;
    await load(); h.refreshDetail(); render();
  }

  function newVariant() { stream('variant', {}, { mode: 'variant' }); }
  function ask(message, mode = 'ask') {
    stream('thread', { stepId: state.current.id, mode, message }, { mode, learner: message });
  }
  // the bottom bar: continue the step's open ask thread, or start one
  const openAsk = () => state.threads.find((t) => t.stepId === state.current.id && t.mode === 'ask' && t.open);
  const canAsk = () => !busy && !finished;
  function askBar(message) {
    const t = openAsk();
    if (!t) return ask(message);
    away.delete(t.id);
    stream(`thread/${t.id}`, { message }, { tid: t.id, mode: t.mode, learner: message });
  }
  function sendOpenAnswer(text) { stream('answer', { answer: text }, { mode: 'grade', learner: text }); }

  function writeAnswer() {
    const c = state.current;
    const q = el('div', {}, mdBlock(c.task));
    if (state.variant) q.append(el('div', { class: 'scenario' }, el('strong', {}, 'Scenario'), mdBlock(state.variant.scenario)));
    q.append(rubricChips(c.rubric));
    h.openEditor({ question: q, label: 'The task', onSend: sendOpenAnswer });
  }

  // ---- pieces ----
  function learnerBubble(text) {
    const d = lineEl('learner', '> ' + text);
    d.classList.add('bubble');
    return d;
  }
  function rubricChips(rubric) {
    return el('div', { class: 'rubric' }, el('span', { class: 'muted' }, 'Judged on'),
      ...rubric.map((r) => el('span', { class: 'rchip' }, `${r.name} ${r.max}`)));
  }
  function btn(label, fn, cls = '', disabled = busy) {
    return el('button', { class: cls, disabled, onclick: fn }, label);
  }
  function inputRow(placeholder, onSend, label = 'Send') {
    const input = el('input', { type: 'text', placeholder, maxLength: 4000 });
    const go = () => { const v = input.value.trim(); if (v) { input.value = ''; onSend(v); } };
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    input.disabled = busy;
    return { row: el('div', { class: 'row-input' }, input, btn(label, go, 'primary')), input };
  }

  // multi-line reply inside a thread: Enter adds a line, Ctrl/Cmd+Enter sends, ⤢ opens the notepad.
  // The draft is kept per thread (same key as the notepad), so re-renders and leaving don't lose it.
  function replyRow(t, lastTutor) {
    const key = `ai-tutor.draft.${h.id}.thread.${t.id}`;
    const send = (v) => { try { localStorage.removeItem(key); } catch { /* no storage */ } stream(`thread/${t.id}`, { message: v }, { tid: t.id, mode: t.mode, learner: v }); };
    const area = el('textarea', { rows: 1, placeholder: 'Reply to the tutor. Enter adds a line, Ctrl+Enter sends.', maxLength: 8000 });
    try { area.value = localStorage.getItem(key) || ''; } catch { /* no storage */ }
    const fit = () => { area.style.height = 'auto'; area.style.height = area.scrollHeight + 2 + 'px'; };
    area.addEventListener('input', () => {
      fit();
      try { if (area.value) localStorage.setItem(key, area.value); else localStorage.removeItem(key); } catch { /* no storage */ }
    });
    const go = () => { const v = area.value.trim(); if (v) { area.value = ''; send(v); } };
    area.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); go(); } });
    area.disabled = busy;
    const expand = el('button', { class: 'expand-btn', title: 'Open a larger editor', ariaLabel: 'Open a larger editor', disabled: busy,
      onclick: () => h.openEditor({ question: lastTutor ? mdBlock(splitChoices(lastTutor.text).text) : null, label: 'Tutor asked', draft: `thread.${t.id}`, onSend: send }) }, '⤢');
    requestAnimationFrame(fit);
    return el('div', { class: 'row-input' }, area, expand, btn('Send', go, 'primary'));
  }

  function choicesFor(t, last) {
    const { choices } = splitChoices(last.text);
    if (!choices.length || !t.open || busy) return null;
    return el('div', { class: 'choices' }, ...choices.map((c, n) => el('button', { class: 'choice', title: `Alt+${n + 1}`, onclick: () => pickChoice(t, c) }, c)));
  }
  // a choice ending with "…" needs a reason: fill the thread input for the learner to finish instead of sending
  function pickChoice(t, text) {
    const fill = text.match(/^(.*?)\s*(…|\.\.\.)$/);
    if (!fill) return stream(`thread/${t.id}`, { message: text }, { tid: t.id, mode: t.mode, learner: text });
    const input = scroll.querySelector(`#thread-${t.id} textarea`);
    if (!input) return;
    input.value = fill[1] + ' — because ';
    input.dispatchEvent(new Event('input'));
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  function threadEl(t) {
    const box = el('div', { class: `thread ${t.mode}`, id: `thread-${t.id}` }, el('div', { class: 'thread-head' }, THREAD_LABELS[t.mode] || t.mode));
    let lastTutor = null;
    for (const m of t.messages) {
      if (m.role === 'tutor') { const d = tutorEl(m.text); box.append(d); lastTutor = m; }
      else if (m.role === 'learner') box.append(learnerBubble(m.text));
      else box.append(lineEl('system', m.text));
    }
    if (live && live.tid === t.id) { box.append(live.el); lastTutor = null; }
    else if (lastTutor && t.open && !busy && !away.has(t.id)) {
      const ch = choicesFor(t, lastTutor);
      if (ch) box.append(ch);
    }
    const here = live && live.tid === t.id;
    if (t.open && !busy && !away.has(t.id)) {
      box.append(replyRow(t, lastTutor), el('div', { class: 'thread-back' }, btn('Back to the lesson', () => { away.add(t.id); render(); }, 'link')));
    } else if (t.open && !busy && !here) {
      box.append(el('div', { class: 'thread-back' }, btn('Continue this conversation', () => { away.delete(t.id); render(); }, 'link')));
    }
    return box;
  }

  // ---- the current step ----
  function stepBody(c) {
    const parts = [];
    if (c.type === 'explain' || c.type === 'example') {
      parts.push(el('div', { class: 'step-tags' }, chip(TYPE_LABELS[c.type]), c.term && chip(c.term, 'term')));
      if (c.title) parts.push(el('h2', { class: 'step-title', dir: 'auto' }, c.title));
      parts.push(mdBlock(c.body));
    } else if (c.type === 'choice') {
      parts.push(el('div', { class: 'step-tags' }, chip('Question')));
      parts.push(mdBlock(c.question));
      const res = retrying ? null : state.steps[state.index].result;
      parts.push(el('div', { class: 'options' }, ...c.options.map((o) => {
        let cls = 'option';
        if (res) { if (o.key === c.answer) cls += ' right'; else if (o.key === res.answer) cls += ' wrong'; }
        return el('button', { class: cls, disabled: busy || !!res, onclick: () => check(o.key) },
          el('span', { class: 'okey' }, o.key), el('span', { dir: 'auto' }, o.text));
      })));
      if (res) parts.push(verdict(res.correct, c.why));
    } else if (c.type === 'short') {
      parts.push(el('div', { class: 'step-tags' }, chip('Question')));
      parts.push(mdBlock(c.question));
      const res = retrying ? null : state.steps[state.index].result;
      if (res) {
        parts.push(el('div', { class: 'line learner bubble', dir: 'auto' }, '> ' + res.answer));
        parts.push(verdict(res.correct, c.why));
      } else {
        const { row } = inputRow('Your answer', (v) => check(v), 'Check');
        parts.push(row);
      }
    } else {
      parts.push(el('div', { class: 'step-tags' }, chip(c.kind === 'assessment' ? 'Assessment' : 'Practice'), c.gate && chip('must pass', 'term')));
      parts.push(mdBlock(c.task));
      if (state.variant) parts.push(el('div', { class: 'scenario' }, el('strong', {}, 'Scenario'), mdBlock(state.variant.scenario)));
      else if (state.needsVariant) parts.push(el('div', { class: 'scenario' }, 'The written scenarios are used up. The tutor writes a new one for your next attempt.'));
      parts.push(rubricChips(c.rubric));
      const r = state.steps[state.index].result;
      if (r) parts.push(el('div', { class: `verdict ${r.passed ? 'ok' : 'bad'}${r.passed && c.gate ? ' celebrate' : ''}` },
        r.passed && c.gate && aura('celebrating', 44),
        `${r.passed ? '✓' : '✗'} ${r.tries?.length > 1 ? `Scores ${r.tries.join(' → ')} · best ${r.total}/100` : `Score ${r.total}/100`}${r.critical ? ' · critical misunderstanding' : ''} · pass mark ${h.getDetail().enrollment.passMark}`));
    }
    return parts;
  }
  function verdict(ok, why) {
    return el('div', { class: `verdict ${ok ? 'ok' : 'bad'}` }, el('strong', {}, ok ? '✓ Correct' : '✗ Not quite'), why && mdBlock(why));
  }

  function actions(c) {
    const row = el('div', { class: 'step-actions' });
    const last = state.index === state.steps.length - 1;
    if (state.canNext) row.append(btn(last ? 'Finish lesson' : 'Next', next, 'primary'));
    // the current open step can always be answered again, passed or not (the best grade counts); practice leaves Next open
    const res = state.steps[state.index].result;
    if (c.type === 'open') {
      const cls = state.canNext ? '' : 'primary';
      if (state.needsVariant) row.append(btn('Get a new scenario', newVariant, cls));
      else row.append(btn(res ? 'Write a new answer' : 'Write answer', writeAnswer, cls));
      // a gated assessment never traps the learner: move on now, pass it later from My courses
      if (c.gate && !state.canNext) row.append(btn('Skip for now', skip, '', busy));
    }
    // a wrong check can be answered again right here
    const checked = state.steps[state.index].result;
    if ((c.type === 'choice' || c.type === 'short') && checked && !checked.correct && !retrying) {
      row.append(btn('Try again', () => { retrying = true; render(); }));
    }
    if (c.type === 'explain' && c.term) row.append(btn('I know this', () => knowTerm(c.term)));
    const explained = state.threads.some((t) => t.stepId === c.id && t.mode === 'explain');
    if ((c.type === 'explain' || c.type === 'example') && !explained) {
      row.append(btn('Explain differently', () => ask('Explain this differently.', 'explain')));
    }
    row.append(btn('Ask the tutor', h.focusBar, '', false));
    return row;
  }

  function reasonBox(c) {
    const res = state.steps[state.index].result;
    if (c.type !== 'choice' || !c.reason || !res || state.threads.some((t) => t.stepId === c.id && t.mode === 'reason')) return null;
    const { row } = inputRow('Why did you choose it? The tutor will comment (not graded).', (v) => ask(v, 'reason'), 'Send');
    return el('div', { class: 'reason' }, row);
  }

  // keepScroll: the learner opened or closed a finished step; stay where they are instead of jumping to the bottom
  function render(keepScroll = false) {
    const top = scroll.scrollTop;
    const kids = [];
    if (finished) {
      // the lesson ended inside this stream: show it, then offer the next lesson
      kids.push(el('section', { class: 'step-card' }, finished.el,
        el('div', { class: 'verdict ok celebrate' }, aura('celebrating', 44), el('strong', {}, '✓ Lesson complete')),
        el('div', { class: 'step-actions' },
          btn('Week review', () => { location.hash = `#/week/${h.id}/${finished.from}`; }, 'primary', false),
          btn('Continue to the next lesson', () => h.reload(), '', false))));
      scroll.replaceChildren(...kids);
      scroll.scrollTop = scroll.scrollHeight;
      return;
    }
    const done = state.steps.slice(0, state.index);
    if (done.length) kids.push(el('div', { class: 'done-list' }, ...done.flatMap((s) => doneItem(s))));
    const c = state.current;
    const card = el('section', { class: 'step-card', id: `step-${c.id}` }, ...stepBody(c));
    const threads = state.threads.filter((t) => t.stepId === c.id && t.mode !== 'variant');
    for (const t of threads) card.append(threadEl(t));
    if (live && !threads.some((t) => t.id === live.tid)) {
      card.append(el('div', { class: `thread ${live.mode}` }, el('div', { class: 'thread-head' }, THREAD_LABELS[live.mode] || live.mode), live.el));
    }
    const reason = !busy && reasonBox(c);
    if (reason) card.append(reason);
    if (notice) card.append(el('div', { class: 'inline-note' }, notice));
    card.append(actions(c));
    kids.push(card);
    scroll.replaceChildren(...kids);
    scroll.scrollTop = keepScroll ? top : scroll.scrollHeight;
  }

  // a finished step opens to show what the learner answered (a task's answer can be copied for the next one)
  function doneItem(s) {
    const row = doneRow(s, (x) => `#/task/${h.id}/${state.item.id}/${x.id}`);
    const answer = s.result?.answer;
    const latest = s.result?.latest;
    const v = s.view;
    if (!answer && !v) return [row];
    row.classList.add('openable');
    row.title = shown.has(s.id) ? 'Hide' : 'Show this step again';
    row.onclick = (ev) => { if (ev.target.closest('a')) return; shown.has(s.id) ? shown.delete(s.id) : shown.add(s.id); render(true); };
    if (!shown.has(s.id)) return [row];
    const copyBtn = (text) => {
      const b = el('button', { class: 'copy-btn', onclick: async () => {
        try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy'; }
      } }, 'Copy');
      return b;
    };
    if (s.type === 'explain' || s.type === 'example') return [row, el('div', { class: 'done-answer' }, mdBlock(v.body))];
    if (s.type === 'choice') {
      return [row, el('div', { class: 'done-answer' }, mdBlock(v.question),
        el('div', { class: 'done-options' }, ...v.options.map((o) => el('div', {
          class: 'done-option' + (o.key === v.answer ? ' right' : o.key === answer ? ' wrong' : ''),
        }, el('span', { class: 'okey' }, o.key), el('span', { dir: 'auto' }, o.text),
          o.key === answer && el('span', { class: 'muted' }, ' · your answer')))),
        v.why && mdBlock(v.why))];
    }
    if (s.type === 'short') {
      return [row, el('div', { class: 'done-answer' }, mdBlock(v.question),
        el('div', {}, 'Your answer: ', el('strong', {}, answer ?? '—')), v.why && mdBlock(v.why))];
    }
    if (!answer) return [row, el('div', { class: 'done-answer' }, mdBlock(v.task))];
    return [row, el('div', { class: 'done-answer' },
      latest && el('div', { class: 'answer-label' }, 'Your latest version (written in the chat, not graded)'),
      latest && el('pre', { class: 'answer-text', dir: 'auto' }, latest),
      latest && el('div', { class: 'step-actions' }, copyBtn(latest)),
      el('div', { class: 'answer-label' }, `The answer that got ${s.result.total}/100`),
      el('pre', { class: 'answer-text', dir: 'auto' }, answer),
      el('div', { class: 'step-actions' }, copyBtn(answer)))];
  }

  render();
  return {
    render, canAsk,
    ask: askBar,
    openAnswerEditor: () => { if (state.current?.type === 'open' && !state.steps[state.index].result?.passed && !state.needsVariant && !busy) writeAnswer(); },
  };
}
