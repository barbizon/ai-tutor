/* ---------- course insights: where learners were corrected, across all runs of a course ---------- */
const CAUSE_LABEL = {
  'unclear-material': 'Unclear material', 'missing-prerequisite': 'Missing prerequisite',
  misconception: 'Misconception', slip: 'Slip', 'tutor-error': 'Tutor error', 'generated-variant': 'Generated variant',
};
const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function causeChips(causes) {
  return el('div', { class: 'cause-chips' }, ...Object.entries(causes).filter(([, n]) => n)
    .map(([k, n]) => el('span', { class: `cause ${k}` }, `${CAUSE_LABEL[k]} ${n}`)));
}

function conceptRow(c) {
  return el('div', { class: 'concept' },
    el('div', { class: 'concept-head' }, el('strong', {}, c.concept), el('span', { class: 'concept-count' }, `${c.count}×`), causeChips(c.causes)),
    el('ul', { class: 'examples' }, ...c.examples.map((e) => el('li', {},
      el('span', {}, `“${e.learnerSaid}” → ${e.correction}`),
      el('span', { class: 'muted ex-meta' }, `${e.run} · ${shortDate(e.at)}`)))));
}

function insightItem(i) {
  return el('article', { class: 'ins-card' },
    el('header', { class: 'ins-head' }, el('h2', {}, i.title.replace(': ', ' — ')), el('span', { class: 'chip' }, `${i.count} correction${i.count === 1 ? '' : 's'}`)),
    ...i.concepts.map(conceptRow));
}

function downloadJson(data, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function showInsights(courses, courseId) {
  const course = courses.find((c) => c.id === courseId) ?? courses[0];
  if (!course) return [header('Course insights', 'Where learners needed correcting.'), empty('📭', 'No courses yet', 'Add one under courses/ and it will show up here.')];
  const data = await api(`/courses/${course.id}/insights`);
  const picker = courses.length > 1 && el('select', { class: 'ins-picker', ariaLabel: 'Course', onchange: (ev) => { location.hash = `#/insights/${ev.target.value}`; } },
    ...courses.map((c) => el('option', { value: c.id, selected: c.id === course.id }, c.title)));
  const total = Object.values(data.totals).reduce((a, b) => a + b, 0);
  const tiles = el('div', { class: 'stats ins-tiles' }, ...Object.entries(data.totals).map(([k, n]) => {
    const t = statTile(CAUSE_LABEL[k], String(n));
    t.classList.add('cause-tile', k);
    return t;
  }));
  const tools = el('div', { class: 'ins-tools' }, picker || '',
    el('button', { onclick: () => downloadJson(data, `${course.id}-insights.json`) }, 'Download JSON'));
  const body = total ? data.items.map(insightItem)
    : [empty('✨', 'No corrections yet', 'Corrections the tutor logs during runs of this course will show up here.')];
  return [header('Course insights', `${course.icon} ${course.title} · ${total} correction${total === 1 ? '' : 's'} across all runs`),
    tools, tiles, el('div', { class: 'ins-list' }, ...body)];
}
