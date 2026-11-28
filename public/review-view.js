/* ---------- review mode: the questions answered wrong come back; no AI, grades and progress stay as they are ---------- */
async function showReview(courses, runId) {
  const first = await api(`/enrollments/${runId}/review`);
  const seen = new Set();                       // asked in this round
  const card = el('section', { class: 'step-card review-card' });
  const key = (q) => `${q.itemId}/${q.stepId}`;
  const back = el('button', { onclick: () => { location.hash = '#/my'; } }, 'Back to my courses');

  const finish = (emoji, title, text, ...buttons) => card.replaceChildren(
    el('div', { class: 'review-done' }, el('div', { class: 'empty-icon' }, emoji === 'mastery' ? aura('celebrating', 72) : icon(emoji, 44)), el('h2', {}, title), el('p', { class: 'muted' }, text),
      el('div', { class: 'step-actions' }, ...buttons)));

  async function next(items) {
    items ??= (await api(`/enrollments/${runId}/review`)).items;
    if (!items.length) return finish('mastery', 'Nothing left to review', 'Every question you got wrong is now learned.', back);
    const q = items.find((x) => !seen.has(key(x)));
    if (!q) {
      return finish('review', 'That was the round', `${items.length} question${items.length === 1 ? ' is' : 's are'} still on your list.`,
        el('button', { class: 'primary', onclick: () => { seen.clear(); next(); } }, 'Go again'), back);
    }
    seen.add(key(q));
    ask(q, items.length);
  }

  function ask(q, left) {
    const result = el('div');
    const answered = (res, given) => {
      for (const b of card.querySelectorAll('.option')) {
        b.disabled = true;
        if (res.answer && b.dataset.key === res.answer) b.classList.add('right');
        else if (!res.correct && b.dataset.key === given) b.classList.add('wrong');
      }
      for (const i of card.querySelectorAll('.row-input input, .row-input button')) i.disabled = true;
      result.replaceChildren(
        el('div', { class: `verdict ${res.correct ? 'ok' : 'bad'}` }, el('strong', {}, res.correct ? '✓ Correct, this one is learned' : '✗ Not quite, it stays on your list'),
          res.why && mdBlock(res.why)),
        el('div', { class: 'step-actions' }, el('button', { class: 'primary', onclick: () => next() }, 'Next')));
    };
    const send = async (given) => {
      try { answered(await api(`/enrollments/${runId}/review`, 'POST', { itemId: q.itemId, stepId: q.stepId, answer: given }), given); }
      catch (x) { result.replaceChildren(el('div', { class: 'error' }, x.message)); }
    };
    let input;
    if (q.type === 'choice') {
      input = el('div', { class: 'options' }, ...q.options.map((o) => {
        const b = el('button', { class: 'option', onclick: () => send(o.key) }, el('span', { class: 'okey' }, o.key), el('span', {}, o.text));
        b.dataset.key = o.key;
        return b;
      }));
    } else {
      const field = el('input', { type: 'text', placeholder: 'Your answer', maxLength: 4000 });
      const go = () => { if (field.value.trim()) send(field.value.trim()); };
      field.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
      input = el('div', { class: 'row-input' }, field, el('button', { class: 'primary', onclick: go }, 'Check'));
    }
    card.replaceChildren(
      el('p', { class: 'muted review-count' }, `Question ${seen.size} · ${left} left to learn`),
      el('div', { class: 'step-tags' }, chip(q.itemTitle.replace(': ', ' · '))),
      mdBlock(q.question), input, result);
    card.querySelector('.row-input input')?.focus();
  }

  if (first.items.length) next(first.items);
  else finish('mastery', 'Nothing to review', 'You have no wrong answers waiting.', back);
  const { course } = first;
  const head = el('p', { class: 'muted' }, `${course.icon} ${course.title}`);
  return [el('a', { class: 'back-link', href: '#/my' }, '← My courses'), header('Review mistakes', 'The questions you got wrong come back until you get them right. This does not change your grades.'), head, card];
}

const reviewBtn = (eid, n) => el('button', { class: 'review-btn', onclick: () => { location.hash = `#/review/${eid}`; } }, icon('review', 15), ` Review mistakes (${n})`);
