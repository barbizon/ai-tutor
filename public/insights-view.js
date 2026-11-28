/* ---------- course insights: what to change in the course, from every run of it ---------- */
const CAUSE_LABEL = {
  'unclear-material': 'Unclear material', 'missing-prerequisite': 'Missing prerequisite',
  misconception: 'Misconception', slip: 'Careless slip', 'tutor-error': 'Tutor error', 'generated-variant': 'Generated scenario',
};
const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function causeChips(causes) {
  return el('div', { class: 'cause-chips' }, ...Object.entries(causes).filter(([, n]) => n)
    .map(([k, n]) => el('span', { class: `cause ${k}` }, `${CAUSE_LABEL[k]} ${n}`)));
}


const TYPE_LABEL = { explain: 'Explain', example: 'Example', choice: 'Multiple choice', short: 'Short answer', open: 'Open task' };

function fmtTime(sec) {
  const m = Math.round(sec / 60);
  if (!sec) return '—';
  if (m < 1) return `${sec}s`;
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

// these rules' evidence repeats the step's own evidence lines
const ECHOED = ['explain', 'rubric', 'distractor'];
const suggestionEl = (x) => el('li', { class: 'sug' },
  el('span', { class: 'sug-icon', ariaHidden: 'true' }, '💡'),
  el('div', {}, el('strong', {}, x.text),
    x.evidence.length && !ECHOED.includes(x.rule) ? el('ul', { class: 'sug-evidence muted' }, ...x.evidence.map((e) => el('li', {}, e))) : ''));

function hotStep(s, top) {
  const fill = el('div', { class: 'bar-fill hot-fill' });
  fill.style.width = Math.max(6, Math.round((s.score / top) * 100)) + '%';
  return el('div', { class: 'hot-step' },
    el('div', { class: 'hot-head' },
      el('span', { class: 'hot-no' }, `Step ${s.number}`), el('span', { class: 'chip kind' }, TYPE_LABEL[s.type] ?? s.type),
      el('strong', { class: 'hot-title' }, s.title)),
    el('div', { class: 'hot-score', title: 'Trouble score: wrong at first try ×3, “explain differently” ×2, questions asked ×2, weak grading criterion ×3, plus tutor corrections' },
      el('div', { class: 'bar' }, fill), el('span', { class: 'muted' }, `trouble ${s.score}`)),
    s.evidence.length ? el('ul', { class: 'evidence' }, ...s.evidence.map((e) => el('li', {}, e))) : '',
    s.suggestions.length ? el('ul', { class: 'sugs' }, ...s.suggestions.map(suggestionEl)) : '');
}

function lessonCard(course, l, top) {
  const quiet = l.quietSteps ? `${l.quietSteps} more step${l.quietSteps === 1 ? '' : 's'} with nothing to report` : '';
  return el('article', { class: 'ins-card' },
    el('header', { class: 'ins-head' },
      el('h2', {}, l.title.replace(': ', ' — ')),
      el('div', { class: 'ins-head-side' }, l.comments > 0 && el('span', { class: 'chip' }, `💬 ${l.comments}`), el('span', { class: 'chip', title: 'How much trouble learners had in this lesson (higher means more)' }, `trouble ${l.score}`),
        l.kind === 'lesson' && el('button', { class: 'primary', onclick: () => improveDialog(course, l) }, 'Improve with AI'))),
    l.suggestions.length ? el('ul', { class: 'sugs lesson-sugs' }, ...l.suggestions.map(suggestionEl)) : '',
    ...l.steps.map((s) => hotStep(s, top)),
    quiet && el('p', { class: 'muted ins-quiet' }, quiet + '.'));
}

/* "Improve with AI": a revise build for one lesson, written into a draft; nothing changes until it is published */
function improveDialog(course, l) {
  const err = el('div', { class: 'error' });
  const close = openModal(el('div', { class: 'setup' },
    el('h2', {}, `Improve “${l.title.replace(': ', ' — ')}”`),
    el('p', { class: 'muted' }, 'The AI rewrites this lesson and its steps in a draft, to fix the problems learners ran into. You review the changes and publish; nothing changes until then.'),
    err,
    el('div', { class: 'modal-actions' },
      el('button', { onclick: () => close() }, 'Cancel'),
      el('button', { class: 'primary', onclick: async () => {
        try { const b = await api('/builds/revise', 'POST', { courseId: course.courseId, itemId: l.itemId }); close(); location.hash = `#/builder/${b.id}`; }
        catch (x) { err.textContent = x.message; }
      } }, 'Improve with AI'))));
}

// total time, with the split by what learners were doing (only time recorded since periods were kept)
function timeTile(sm) {
  const tile = statTile('Time on the course', fmtTime(sm.activeSeconds), sm.onScreen ? 'time on screen' : 'breaks over 30 min left out');
  const split = studyKinds(sm.timeKinds);
  if (split) tile.append(el('span', { class: 'stat-sub time-split' }, split));
  return tile;
}

function summaryTiles(sm) {
  const tokens = sm.tokens.input + sm.tokens.cached + sm.tokens.output;
  return el('div', { class: 'stats ins-tiles' },
    statTile('Course starts', String(sm.runs)),
    statTile('First-try accuracy', sm.firstTryAccuracy === null ? '—' : sm.firstTryAccuracy + '%', 'checks answered right at once'),
    statTile('Average grade', sm.avgGrade === null ? '—' : String(sm.avgGrade), 'open tasks'),
    timeTile(sm),
    statTile('Rating', sm.rating.count ? `★ ${sm.rating.avg}` : '—', sm.rating.count ? `${sm.rating.count} rating${sm.rating.count === 1 ? '' : 's'}` : 'nobody rated yet'),
    statTile('AI used (tokens)', compact(tokens), 'all learners'));
}

// credits the course used: total, the averages, and the estimate next to the real average per finished course
function creditsBlock(cr) {
  const n = (v) => v === null ? '—' : fmtCredits(v);
  const est = cr.estimate
    ? `Estimated ≈${fmtCredits(cr.estimate.credits)} (${cr.estimate.basis === 'measured' ? 'measured from finished courses' : 'from the course structure'})`
      + (cr.perFinishedRun === null ? ' · nobody has finished the course yet' : ` · actual average ${fmtCredits(cr.perFinishedRun)} per finished course`)
    : '';
  return el('section', { class: 'ins-credits' }, el('h2', {}, 'Credits used'),
    el('div', { class: 'stats ins-tiles' },
      statTile('Total', n(cr.total), cr.build ? `${fmtCredits(cr.build)} of it building the course` : 'all learners'),
      statTile('Per learner', n(cr.perLearner), 'average'),
      statTile('Per lesson', n(cr.perLesson), 'average, one learner'),
      statTile('Per finished course', n(cr.perFinishedRun), cr.finishedRuns ? `${cr.finishedRuns} finished` : 'nobody finished yet')),
    est && el('p', { class: 'muted ins-estimate' }, est));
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

function commentsSection(list) {
  return el('section', { class: 'ins-comments' }, el('h2', {}, `Learner comments (${list.length})`),
    list.length ? el('ul', { class: 'cmt-list' }, ...list.map((c) => el('li', { class: 'cmt' },
      el('div', { class: 'cmt-where muted' }, `${c.itemTitle.replace(': ', ' · ')}${c.stepNumber ? ` · step ${c.stepNumber}` : ''}`),
      el('div', {}, c.text),
      el('div', { class: 'muted ex-meta' }, `${c.userName} · ${timeAgo(c.at)}`))))
      : el('p', { class: 'muted' }, 'No comments yet.'));
}

async function showInsights(allCourses, courseId) {
  const courses = allCourses.filter((c) => c.canEdit);      // only the creator (and admins) see a course's insights
  const course = courses.find((c) => c.id === courseId) ?? courses[0];
  if (!course) return [header('Course insights', 'What to change in a course.'), empty('book', 'No courses of yours yet', 'Insights are for the courses you created. Create one in the Course builder.')];
  const data = await api(`/courses/${course.id}/insights`);
  const picker = courses.length > 1 && el('select', { class: 'ins-picker', ariaLabel: 'Course', onchange: (ev) => { location.hash = `#/insights/${ev.target.value}`; } },
    ...courses.map((c) => el('option', { value: c.id, selected: c.id === course.id }, c.title)));
  const tools = el('div', { class: 'ins-tools' }, picker || '',
    el('button', { onclick: () => downloadJson(data, `${course.id}-insights.json`) }, 'Download data'));
  const sub = `${course.icon} ${course.title} · started ${data.summary.runs} time${data.summary.runs === 1 ? '' : 's'}`;
  if (!data.summary.runs) {
    return [header('Course insights', sub), tools, empty('book', 'Nobody has started this course yet', 'Once learners work through it, the steps that tripped them up show up here, with what to change.')];
  }
  const top = Math.max(1, ...data.lessons.flatMap((l) => l.steps.map((s) => s.score)));
  const lessons = data.lessons.length ? data.lessons.map((l) => lessonCard(data, l, top))
    : [empty('target', 'Nothing stands out', 'No step has caused trouble so far.')];
  const total = Object.values(data.corrections.totals).reduce((a, b) => a + b, 0);
  const all = el('details', { class: 'ins-all' },
    el('summary', {}, `All tutor corrections (${total})`),
    total ? el('div', { class: 'ins-list' }, ...data.corrections.items.map(insightItem))
      : el('p', { class: 'muted' }, 'The tutor has logged no corrections yet.'));
  return [header('Course insights', sub), tools, summaryTiles(data.summary), creditsBlock(data.credits), el('div', { class: 'ins-list' }, ...lessons), commentsSection(data.comments), all];
}
