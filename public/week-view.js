/* ---------- Week review: how a finished lesson went and how to get better. Grades here come from the lesson; the drills are
   practice only and never change them. The position never moves. ---------- */

// the task on the left, the answer on the right (the same editor as "Write answer" in a lesson)
function answerOverlay({ title, subtitle, task, draftKey, onSend }) {
  const area = el('textarea', { class: 'editor-area', spellcheck: false, placeholder: 'Write your answer here. Enter adds a line.' });
  try { area.value = localStorage.getItem(draftKey) || ''; } catch { /* no storage */ }
  const count = el('span', { class: 'editor-count' });
  const question = el('div', { class: 'editor-question tall' }, el('div', { class: 'editor-question-label' }, 'The drill'), el('div', { class: 'tutor' }, task));
  const close = () => { overlay.remove(); };
  const send = () => {
    const text = area.value.trim();
    if (!text) return;
    try { localStorage.removeItem(draftKey); } catch { /* no storage */ }
    close();
    onSend(text);
  };
  const overlay = el('div', { class: 'editor-overlay' },
    el('div', { class: 'editor', role: 'dialog', ariaLabel: 'Your answer' },
      el('div', { class: 'editor-head' }, el('h2', {}, title), el('span', { class: 'muted' }, subtitle)),
      el('div', { class: 'editor-body split' }, question, splitter(question), area),
      el('div', { class: 'editor-foot' }, count, el('button', { onclick: close }, 'Back to the review'),
        el('button', { class: 'primary', onclick: send }, 'Send', el('span', { class: 'hint' }, 'Ctrl+Enter')))));
  const refresh = () => {
    const words = area.value.split(/\s+/).filter(Boolean).length;
    count.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
  };
  area.addEventListener('input', () => {
    try { if (area.value) localStorage.setItem(draftKey, area.value); else localStorage.removeItem(draftKey); } catch { /* no storage */ }
    refresh();
  });
  area.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); send(); }
  });
  overlay.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(); });
  document.body.append(overlay);
  refresh();
  area.focus();
}

// a task's label is the first line of its markdown ("- **Deliverable**: ..."): show it as plain text
const plainLabel = (t) => t.replace(/^[-*]\s*/, '').replace(/\*\*/g, '');

async function showWeek(courses, runId, itemId) {
  const base = `/enrollments/${runId}`;
  let v = await api(`${base}/week/${itemId}`);
  const page = el('div', { class: 'week-page' });
  let writing = false;          // the AI is writing the review
  let grading = null;           // { id, learner, raw }: a drill answer or follow-up being streamed
  let failure = '';

  // one SSE call; `onText` gets the tutor's streamed text (the review itself streams nothing)
  async function stream(path, body, onText) {
    let error = '';
    try {
      const res = await fetch(`/api${path}`, { method: 'POST', body: JSON.stringify(body) });
      if (!res.ok) error = errText((await res.json()).error);
      else {
        const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '', raw = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const chunks = buf.split('\n\n'); buf = chunks.pop();
          for (const c of chunks) {
            const e = JSON.parse(c.replace(/^data: /, ''));
            if (e.type === 'text') { raw += e.delta; onText?.(raw); }
            else if (e.type === 'tool') raw = '';
            else if (e.type === 'error') error = errText(e.message);
          }
        }
      }
    } catch (x) { error = x.message; }
    refreshCredits();
    return error;
  }

  async function reload() { v = await api(`${base}/week/${itemId}`); render(); }

  async function writeReview() {
    writing = true; failure = ''; render();
    failure = await stream(`${base}/week/${itemId}/write`, {});
    writing = false;
    await reload();
  }

  // a drill answer or a follow-up question about it, streamed into the drill's card
  async function talk(drillId, path, body, learner) {
    grading = { id: drillId, learner, raw: '' }; failure = ''; render();
    failure = await stream(path, body, (raw) => { grading.raw = raw; render(); });
    grading = null;
    await reload();
  }

  const answerDrill = (d) => answerOverlay({
    title: 'Your answer', subtitle: v.item.title.replace(': ', ' · '), task: mdBlock(d.task), draftKey: `ai-tutor.draft.${runId}.drill.${d.id}`,
    onSend: (text) => talk(d.id, `${base}/week/${itemId}/drill/${d.id}/answer`, { answer: text }, text),
  });

  const section = (title, ...kids) => el('section', { class: 'step-card week-sec' }, el('h3', {}, title), ...kids);

  const goOn = () => v.position === 'completed'
    ? el('button', { class: 'primary', onclick: () => { location.hash = '#/my'; } }, 'Back to my courses')
    : el('button', { class: 'primary', onclick: () => { location.hash = `#/run/${runId}`; } }, v.nextTitle ? `Continue to ${v.nextTitle.replace(': ', ' · ')}` : 'Back to the lesson');

  function tasksSection() {
    const status = (t) => t.skipped ? el('span', { class: 'bad' }, 'Skipped') : el('span', { class: t.passed ? 'ok' : 'bad' }, t.passed ? '✓ Passed' : '✗ Not passed');
    const rows = v.tasks.map((t) => el('tr', {},
      el('td', {}, plainLabel(t.title)), el('td', {}, chip(t.kind === 'assessment' ? 'Assessment' : 'Practice')),
      el('td', {}, t.tries.length ? t.tries.join(' → ') : '—'), el('td', { class: 'num' }, t.best === null ? '—' : String(t.best)),
      el('td', {}, status(t)),
      el('td', {}, t.canRaise ? el('a', { class: 'tg-link', href: `#/task/${runId}/${itemId}/${t.stepId}` }, 'Try again') : '')));
    const c = v.checks;
    const checks = c.total ? el('div', { class: 'week-checks' },
      el('p', {}, el('strong', {}, `${c.right} of ${c.total}`), ' checks right first time.',
        c.reviewCount ? el('a', { class: 'tg-link', href: `#/review/${runId}` }, ` Review mistakes (${c.reviewCount})`) : ''),
      c.wrong.length ? el('ul', { class: 'week-list' }, ...c.wrong.map((w) => el('li', {}, w.question))) : '') : '';
    return section('Exercises and grades',
      rows.length ? el('table', { class: 'rec-table week-table' }, el('tr', {}, ...['Task', 'Kind', 'Tries', 'Best', 'Result', ''].map((h) => el('th', {}, h))), ...rows)
        : el('p', { class: 'muted' }, 'This lesson had no graded tasks.'), checks);
  }

  function weakSection() {
    if (!v.weak.length && !v.checks.wrong.length) return section('What is not strong yet', el('p', { class: 'muted' }, 'Nothing weak this week — every task and check was right.'));
    return section('What is not strong yet', el('ul', { class: 'week-list' },
      ...v.weak.map((w) => el('li', {}, el('strong', {}, `${w.name}`), el('span', { class: 'muted' }, ` · ${plainLabel(w.task)} · ${w.earned}/${w.max}`),
        ...w.reasons.map((r) => el('div', { class: 'muted' }, r)))),
      ...v.checks.wrong.map((w) => el('li', {}, el('strong', {}, w.title), el('span', { class: 'muted' }, ' · wrong the first time'), el('div', { class: 'muted' }, w.question)))));
  }

  const conversation = (d) => el('div', { class: 'thread grade' },
    ...d.thread.messages.map((m) => m.role === 'learner' ? lineEl('learner bubble', '> ' + m.text)
      : m.role === 'tutor' ? (() => { const t = tutorEl('', 'teaching'); setTutorText(t, m.text); return t; })() : lineEl('system', m.text)));

  function replyBox(d) {
    const input = el('input', { type: 'text', placeholder: 'Ask the tutor about this drill', maxLength: 4000, disabled: !!grading || writing });
    const go = () => {
      const text = input.value.trim();
      if (text) talk(d.id, `${base}/player/thread/${d.thread.id}`, { message: text }, text);
    };
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    return el('div', { class: 'row-input' }, input, el('button', { disabled: !!grading || writing, onclick: go }, 'Ask'));
  }

  function drillCard(d, n) {
    const live = grading?.id === d.id;
    const last = d.latest;
    return el('article', { class: 'drill' },
      el('div', { class: 'step-tags' }, chip(`Drill ${n}`), chip(d.weak, 'plain')),
      mdBlock(d.task),
      el('div', { class: 'rubric' }, el('span', { class: 'muted' }, 'Judged on'), ...d.rubric.map((r) => el('span', { class: 'rchip' }, `${r.name} ${r.max}`))),
      last && el('div', { class: 'verdict' }, d.tries.length > 1 ? `Scores ${d.tries.join(' → ')} · best ${d.best}/100` : `Score ${last.total}/100`,
        el('div', { class: 'rchips' }, ...last.items.map((i) => el('span', { class: 'rchip' + (i.earned / i.max < 0.75 ? ' low' : '') }, `${i.name} ${i.earned}/${i.max}`)))),
      d.thread && conversation(d),
      live && el('div', { class: 'thread grade drill-live' }, lineEl('learner bubble', '> ' + grading.learner),
        grading.raw ? tutorEl(grading.raw, 'evaluating') : auraStatus('evaluating', 'Checking your answer…')),
      d.thread && !live && replyBox(d),
      el('div', { class: 'step-actions' }, el('button', { class: 'primary', disabled: !!grading || writing, onclick: () => answerDrill(d) }, d.tries.length ? 'Answer again' : 'Answer')),
      el('p', { class: 'muted drill-note' }, 'Practice — does not change your grades. Raise a real grade with "Try again" on the task.'));
  }

  // the review's sections in the order of the page; the data sections never wait for the AI
  function sections() {
    const ai = v.ai;
    const data = [tasksSection(), weakSection()];
    if (writing) return [section('Your review', auraStatus('thinking', 'Writing your review…')), ...data];
    if (!ai) {
      return [section('Your review',
        el('p', { class: 'muted' }, 'A short summary of the week, what to do about the weak points, and a few practice drills. It uses a little of your credits.'),
        failure && el('div', { class: 'error' }, failure.startsWith('Could not') ? failure : `Could not write the review — ${failure}`),
        el('div', { class: 'step-actions' }, el('button', { class: 'primary', onclick: writeReview }, failure ? 'Try again' : 'Write my review'))), ...data];
    }
    return [
      section('Summary', mdBlock(ai.summary)),
      ...data,
      section('What to do next', ai.recommendations.length
        ? el('ol', { class: 'week-list' }, ...ai.recommendations.map((r) => el('li', {}, el('strong', {}, r.weak), el('div', {}, r.todo),
          el('a', { class: 'tg-link', href: `#/run/${runId}/item/${itemId}` }, `Re-read: ${r.stepTitle}`))))
        : el('p', { class: 'muted' }, 'Nothing to improve.')),
      section('Practice the weak points', ai.drills.length ? el('div', { class: 'drills' },
        failure && el('div', { class: 'error' }, failure), ...ai.drills.map((d, i) => drillCard(d, i + 1)),
        el('div', { class: 'step-actions' }, el('button', { disabled: !!grading, onclick: writeReview }, 'New drills')))
        : el('p', { class: 'muted' }, 'No drills: there is nothing weak to practise.')),
    ];
  }

  function render() {
    page.replaceChildren(el('div', { class: 'week-nav' }, goOn()), ...sections(), el('div', { class: 'week-nav' }, goOn()));
  }

  render();
  const date = v.finishedAt ? new Date(v.finishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return [el('a', { class: 'back-link', href: '#/my' }, '← My courses'),
    header(v.item.title.replace(': ', ' · '), `Week review${date ? ` · finished ${date}` : ''}`), page];
}
