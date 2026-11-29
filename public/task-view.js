/* ---------- one graded task, answered again for a better grade, from anywhere in the course; the position never moves ---------- */
async function showTask(courses, runId, itemId, stepId) {
  const base = `/enrollments/${runId}/player`;
  let v = await api(`${base}/task`, 'POST', { itemId, stepId });
  const page = el('div', { class: 'task-page' });
  let busy = false;

  // the answer that got the latest grade: the starting point of the fix
  const lastAnswer = () => v.threads.at(-1)?.messages.find((m) => m.role === 'learner')?.text ?? '';

  function conversation(t) {
    return el('div', { class: 'thread grade' }, el('div', { class: 'thread-head' }, 'Grade'),
      ...t.messages.map((m) => m.role === 'learner' ? lineEl('learner bubble', '> ' + m.text)
        : m.role === 'tutor' ? (() => { const d = tutorEl('', 'teaching'); setTutorText(d, m.text); return d; })()
        : lineEl('system', m.text)));
  }

  async function stream(path, body, into, mood) {
    busy = true; render();
    const status = auraStatus(mood, mood === 'evaluating' ? 'Checking your answer…' : 'Thinking…');
    into.append(status);
    let box = null, raw = '';
    try {
      const res = await fetch(`/api${base}/${path}`, { method: 'POST', body: JSON.stringify(body) });
      if (!res.ok) into.append(lineEl('system', (await res.json()).error));
      else {
        const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const chunks = buf.split('\n\n'); buf = chunks.pop();
          for (const c of chunks) {
            const e = JSON.parse(c.replace(/^data: /, ''));
            if (e.type === 'text') {
              raw += e.delta; status.remove();
              if (!box) { box = tutorEl('', mood); into.append(box); }
              setTutorText(box, raw);
            } else if (e.type === 'tool') { box = null; raw = ''; }
            else if (e.type === 'error') into.append(lineEl('system', e.message));
          }
        }
      }
    } catch (x) { into.append(lineEl('system', x.message)); }
    status.remove();
    refreshCredits();
    busy = false;
    v = await api(`${base}/task`, 'POST', { itemId, stepId });
    render();
  }

  function answerBox() {
    const area = el('textarea', { class: 'task-answer', rows: 10, placeholder: 'Your answer. Enter adds a line, Ctrl+Enter sends.', maxLength: 20000 });
    area.value = lastAnswer();
    const send = () => {
      const text = area.value.trim();
      if (!text || busy) return;
      const live = el('div', { class: 'thread grade' }, el('div', { class: 'thread-head' }, 'Grade'), lineEl('learner bubble', '> ' + text));
      page.querySelector('.task-threads').append(live);
      stream('raise', { itemId, stepId, answer: text }, live, 'evaluating');
    };
    area.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); send(); } });
    return el('div', { class: 'task-answer-box' },
      el('p', { class: 'muted' }, v.threads.length ? 'Your last graded answer is below. Fix it and send it for a new grade.' : 'Write your answer and send it for a grade.'),
      area, el('div', { class: 'step-actions' }, el('button', { class: 'primary', disabled: busy, title: 'Ctrl+Enter', onclick: send }, 'Send for a new grade')));
  }

  // a follow-up question about the latest grade ("why did I lose these points?")
  function replyBox(t) {
    const input = el('input', { type: 'text', placeholder: 'Ask the tutor about this grade', maxLength: 4000, disabled: busy });
    const go = () => {
      const text = input.value.trim();
      if (!text || busy) return;
      const into = page.querySelector('.task-threads .thread:last-child');
      into.append(lineEl('learner bubble', '> ' + text));
      stream(`thread/${t.id}`, { message: text }, into, 'thinking');
    };
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    return el('div', { class: 'row-input' }, input, el('button', { disabled: busy, onclick: go }, 'Ask'));
  }

  function render() {
    if (busy) return;               // the live stream owns the page until it ends
    const s = v.step;
    const b = v.best;
    const verdict = !b ? el('div', { class: 'verdict bad' }, `Skipped, not answered yet · pass mark ${v.passMark}`)
      : el('div', { class: `verdict ${b.passed ? 'ok' : 'bad'}` },
        `${b.passed ? '✓' : '✗'} ${b.tries.length > 1 ? `Scores ${b.tries.join(' → ')} · best ${b.total}/100` : `Score ${b.total}/100`} · pass mark ${v.passMark}`);
    const last = v.threads.at(-1);
    page.replaceChildren(
      el('section', { class: 'step-card' },
        el('div', { class: 'step-tags' }, chip(s.kind === 'assessment' ? 'Assessment' : 'Practice'), chip(v.item.title.replace(': ', ' · '))),
        mdBlock(s.task),
        v.scenario && el('div', { class: 'scenario' }, el('strong', {}, 'Scenario'), mdBlock(v.scenario)),
        el('div', { class: 'rubric' }, el('span', { class: 'muted' }, 'Judged on'), ...s.rubric.map((r) => el('span', { class: 'rchip' }, `${r.name} ${r.max}`))),
        verdict),
      el('div', { class: 'task-threads' }, ...v.threads.map(conversation)),
      last && replyBox(last),
      v.canRaise ? answerBox()
        : el('div', { class: 'verdict ok celebrate' }, aura('celebrating', 44), el('strong', {}, '✓ Passed. This grade is done.')));
  }

  render();
  const back = v.current ? `#/run/${runId}` : '#/my';
  return [el('a', { class: 'back-link', href: back }, v.current ? '← Back to the lesson' : '← My courses'),
    header(v.label, 'Answer again for a better grade. The best grade counts, and your place in the course stays where it is.'), page];
}
