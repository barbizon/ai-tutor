/* ---------- certificate of a completed run, with strong points and points to work on (all computed, no AI) ---------- */
const certDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function pointList(title, points, emptyText, cls) {
  return el('section', { class: `cert-points ${cls}` }, el('h2', {}, title),
    points.length ? el('ul', {}, ...points.map((p) => el('li', {}, p.text))) : el('p', { class: 'muted' }, emptyText));
}

async function showCertificate(courses, runId) {
  const c = await api(`/enrollments/${runId}/certificate`);
  const score = c.averageScore === null ? [] : [el('span', {}, 'with an average final score of '), el('strong', {}, `${c.averageScore}%`)];
  const sheet = el('section', { class: 'certificate' },
    el('div', { class: 'cert-frame' },
      el('div', { class: 'cert-seal', ariaHidden: 'true' }, '★'),
      el('p', { class: 'cert-kicker' }, 'Maestrivo'),
      el('h1', { class: 'cert-title' }, 'Certificate of Completion'),
      el('p', { class: 'cert-line' }, 'This certifies that'),
      el('p', { class: 'cert-name' }, c.learner),
      el('p', { class: 'cert-line' }, 'has completed the course'),
      el('p', { class: 'cert-course' }, el('span', { class: 'cert-icon' }, c.course.icon), c.course.title),
      el('p', { class: 'cert-line' }, ...score, score.length ? el('span', {}, ', ') : '', el('span', {}, `pass mark ${c.passMark}%`)),
      el('div', { class: 'cert-foot' }, el('span', {}, certDate(c.completedAt)), el('span', { class: 'muted' }, 'Date of completion'))));
  sheet.style.setProperty('--course', c.course.color);
  const lists = el('div', { class: 'cert-lists' },
    pointList('Stronger points', c.strengths, 'Not enough graded work yet to show strong points.', 'strong'),
    pointList('Points to work on', c.weaknesses, 'Nothing stands out. Well done.', 'weak'));
  return [el('a', { class: 'back-link no-print', href: '#/my' }, '← My courses'),
    el('div', { class: 'cert-tools no-print' },
      el('div', { class: 'cert-congrats' }, aura('celebrating', 56), el('div', {}, el('strong', {}, `Congratulations, ${c.learner}!`), el('p', { class: 'muted' }, 'You completed this course.'))),
      el('button', { class: 'primary', onclick: () => window.print() }, 'Print')),
    sheet, lists];
}

const certificateBtn = (eid) => el('button', { class: 'certificate-btn', onclick: () => { location.hash = `#/certificate/${eid}`; } }, icon('mastery', 15), ' Certificate');
