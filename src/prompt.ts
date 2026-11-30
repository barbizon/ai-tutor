import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.ts';
import { readCourseFile } from './courses.ts';
import type { Course } from './courses.ts';
import { englishName } from './languages.ts';
import { isPass } from './grading.ts';
import { effectiveScores, gateStatus } from './tools.ts';
import { knownTerms, lastNotes, listThreads, readAttempts, readCorrections, readCheckpoint, readMessages, readRecaps, readWeekReviews } from './enrollment.ts';
import type { AttemptRecord, Progress, Thread } from './enrollment.ts';
import { loadSteps, stepLabel } from './steps.ts';
import type { Step } from './steps.ts';
import { weekFacts } from './week-facts.ts';

const MAX_NOTES = 15;
const MAX_CORRECTIONS = 5;
const LEARNER_CAUSES = ['misconception', 'missing-prerequisite', 'slip'];

// the learner's own latest mix-ups (not tutor errors or unclear material), so the tutor can recheck them later
function pastCorrections(eid: string): string {
  return readCorrections(eid).filter((c) => LEARNER_CAUSES.includes(c.cause)).slice(-MAX_CORRECTIONS)
    .map((c) => `- ${c.itemId}, ${c.concept}: said "${c.learnerSaid.replace(/\s+/g, ' ').slice(0, 120)}" → ${c.correction.replace(/\s+/g, ' ').slice(0, 160)} (${c.cause})`)
    .join('\n');
}

// full item list only for the module the learner is in; the others get one line
function outline(course: Course, p: Progress): string {
  const pos = course.items.findIndex((i) => i.id === p.position);
  const done = pos < 0 ? course.items.length : pos;      // items before the position are passed
  const currentModule = course.items[pos]?.moduleId;
  const lines = [`# Course outline: ${course.title} (style: ${course.style})`];
  if (course.category) lines.push(`Category: ${course.category}`);
  lines.push(`Course language: ${englishName(course.language)}`);
  for (const m of course.modules) {
    const items = course.items.filter((x) => x.moduleId === m.id);
    if (m.id !== currentModule) {
      const passed = items.filter((i) => course.items.indexOf(i) < done).length;
      lines.push(`Module ${m.id}: ${m.title} (${items.length} items, ${passed} passed)`);
      continue;
    }
    lines.push(`Module ${m.id}: ${m.title}`);
    for (const i of items) lines.push(`- ${i.id} (${i.kind}${i.gated ? ', gated' : ''}): ${i.title}`);
  }
  return lines.join('\n');
}

// What the tutor needs to carry on an exercise in progress after a fresh start: the ungraded rubric, the last grade.
function exerciseState(p: Progress, attempts: AttemptRecord[]): string[] {
  const rubrics = attempts.filter((a): a is Extract<AttemptRecord, { type: 'rubric' }> => a.type === 'rubric' && a.gateId === p.position);
  const scored = effectiveScores(attempts).filter((s) => s.gateId === p.position);
  const out: string[] = [];
  const pending = rubrics.at(-1);
  if (pending && !scored.some((s) => s.assessmentId === pending.assessmentId)) {
    out.push(`Pending exercise ${pending.assessmentId} (${pending.kind}), ungraded. Scenario: ${pending.scenario}`,
      `Published rubric: ${pending.items.map((i) => `${i.name} ${i.max}`).join('; ')}`);
  }
  const last = scored.at(-1);
  if (last) {
    out.push(`Last grade ${last.assessmentId} (${last.kind}): ${last.result.total}/100${last.result.critical ? ', critical misconception' : ''}`);
    for (const i of last.result.items) {
      const why = i.deductions.map((d) => `-${d.points} ${d.reason}`).join('; ');
      out.push(`- ${i.name} ${i.earned}/${i.max}${why ? ': ' + why : ''}`);
    }
  }
  return out;
}

export const MAX_RECAP_CHARS = 200;

// one line per passed lesson: what the tutor wrote when the learner moved on
function passedLessons(course: Course, p: Progress): string[] {
  return readRecaps(p.id).map((r) => {
    const title = course.items.find((i) => i.id === r.itemId)?.title ?? '';
    return `- ${r.itemId} ${title}: ${r.text.replace(/\s+/g, ' ').trim().slice(0, MAX_RECAP_CHARS)}`;
  });
}

// the learner's state right now: it changes during a session, so a resumed session gets it in the turn message
export function stateBlock(course: Course, p: Progress): string {
  const attempts = readAttempts(p.id);
  const gates = gateStatus(course, p, attempts);
  const scores = effectiveScores(attempts).slice(-3)
    .map((s) => `- ${s.assessmentId} (${s.kind}): ${s.result.total}/100${s.result.critical ? ' critical misconception' : ''}`);
  const passed = passedLessons(course, p);
  const notes = lastNotes(p.id, MAX_NOTES);
  const exercise = exerciseState(p, attempts);
  const checkpoint = readCheckpoint(p.id).trim();
  return [
    '# Current state',
    `Today: ${new Date().toISOString().slice(0, 10)}`,
    `Position: ${p.position}`,
    `Pass mark: ${p.passMark} (current; no critical misconception allowed)`,
    `Gates: ${Object.entries(gates).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    `Last scores:\n${scores.join('\n') || '- none yet'}`,
    ...(passed.length ? [`Passed lessons:\n${passed.join('\n')}`] : []),
    ...(exercise.length ? [`Current item, exercise state:\n${exercise.join('\n')}`] : []),
    `Learner notes (last ${MAX_NOTES}):\n${notes || '- none yet'}`,
    `Past corrections (last ${MAX_CORRECTIONS}):\n${pastCorrections(p.id) || '- none yet'}`,
    `Last checkpoint:\n${checkpoint || 'none'}`,
  ].join('\n');
}

export function buildSystemPrompt(course: Course, p: Progress): string {
  const current = course.items.find((i) => i.id === p.position);
  const parts = [
    // the Threads section is only for thread turns, which have their own prompt
    fs.readFileSync(path.join(ROOT, 'platform', 'tutor-rules.md'), 'utf8').split(/^(?=## )/m).filter((sec) => !sec.startsWith('## Threads') && !sec.startsWith('## Week review')).join('').trim(),
    readCourseFile(course, 'tutor.md').trim(),
    outline(course, p),
    stateBlock(course, p),
  ];
  if (current) parts.push(`# Current lesson file (${current.id})\n${readCourseFile(course, current.file).trim()}`);
  if (course.items[0]?.id === p.position && readMessages(p.id).length === 0 && fs.existsSync(path.join(course.dir, 'placement.md'))) {
    parts.push(`# Placement\n${readCourseFile(course, 'placement.md').trim()}`);
  }
  return parts.join('\n\n');
}

export function buildTurnMessage(eid: string, learnerText: string | null, p: Progress): string {
  const prefix = p.session && p.session.passMarkSeen !== p.passMark ? `[Pass mark changed to ${p.passMark}.] ` : '';
  return prefix + (learnerText ?? '[The learner opened the console. Greet briefly and start or resume.]');
}

// the "## <heading>" sections of the platform rules whose heading starts with one of `names`
function ruleSections(names: string[]): string {
  const rules = fs.readFileSync(path.join(ROOT, 'platform', 'tutor-rules.md'), 'utf8');
  return rules.split(/^(?=## )/m).filter((sec) => names.some((n) => sec.startsWith(`## ${n}`))).join('\n').trim();
}

// the lesson's "## <name>" section (Key terms with definitions, Outcomes)
function lessonSection(course: Course, itemFile: string, name: string): string {
  const text = readCourseFile(course, itemFile);
  const start = text.search(new RegExp(`^## ${name}`, 'm'));
  if (start < 0) return '';
  const rest = text.slice(start);
  const end = rest.slice(3).search(/^## /m);
  return (end < 0 ? rest : rest.slice(0, end + 3)).trim();
}

// open: the answer key and tutor notes go in; false while the learner has not answered yet and only asks about the step
function stepBlock(step: Step, variant: string | null, open = true): string {
  const out = [`Step ${step.id} (${step.type})${step.title ? `: ${step.title}` : ''}`];
  if (step.type === 'explain' || step.type === 'example') out.push(step.body.trim());
  if (step.type === 'choice') {
    out.push(`Question: ${step.question}`, ...step.options.map((o) => `${o.key}. ${o.text}`));
    if (open) out.push(`Correct answer: ${step.answer}`, `Why: ${step.why ?? ''}`);
  }
  if (step.type === 'short') {
    out.push(`Question: ${step.question}`);
    if (open) out.push(`Accepted: ${step.accept.map((a) => 'number' in a ? `${a.number} (tolerance ${a.tolerance ?? 0})` : a.text).join('; ')}`, `Why: ${step.why ?? ''}`);
  }
  if (step.type === 'open') {
    out.push(`Task:\n${step.task.trim()}`);
    if (variant) out.push(`Scenario for this attempt: ${variant}`);
    out.push('Rubric:', ...step.rubric.map((r) => `- ${r.name} ${r.max}: ${r.guidance ?? ''}`));
    if (step.notes && open) out.push(`Tutor-only notes:\n${step.notes.trim()}`);
  }
  return out.join('\n');
}

// the latest grade of every graded open step in this lesson, with its deductions, so any thread can answer "why this score".
// Each comes with the answer it was given for, so the learner never has to paste earlier work again.
function lessonGrades(eid: string, attempts: AttemptRecord[], itemId: string, stepId: string, passMark: number): string {
  const rubrics = attempts.filter((a): a is Extract<AttemptRecord, { type: 'rubric' }> => a.type === 'rubric' && a.gateId === itemId);
  const scores = new Map(effectiveScores(attempts).map((s) => [s.assessmentId, s]));
  // per step: the best grade (the latest of equal ones) and how many graded attempts
  const latest = new Map<string, { scenario: string; id: string; tries: number }>();
  for (const r of rubrics) {
    if (!r.stepId || !scores.has(r.assessmentId)) continue;
    const had = latest.get(r.stepId);
    const better = !had || scores.get(r.assessmentId)!.result.total >= scores.get(had.id)!.result.total;
    latest.set(r.stepId, { scenario: better ? r.scenario : had!.scenario, id: better ? r.assessmentId : had!.id, tries: (had?.tries ?? 0) + 1 });
  }
  const out: string[] = [];
  for (const [sid, g] of latest) {
    const res = scores.get(g.id)!.result;
    out.push(`- Step ${sid}${sid === stepId ? ' (this step)' : ''}, "${g.scenario}": best ${res.total}/100 (${g.tries} graded attempt${g.tries === 1 ? '' : 's'})`
      + (res.critical ? ', critical misconception' : '')
      + (isPass(res, passMark) ? ' - passed' : ' - not passed'));
    for (const it of res.items) {
      out.push(`  - ${it.name} ${it.earned}/${it.max}${it.deductions?.length ? ': ' + it.deductions.map((d) => `${d.reason} (-${d.points})`).join('; ') : ''}`);
    }
    const t = listThreads(eid).find((x) => x.mode === 'grade' && x.assessmentId === g.id);
    const answer = t && readMessages(eid).find((m) => m.threadId === t.id && m.role === 'learner');
    if (answer) out.push(`  - The answer that was graded:\n${answer.text.split('\n').map((l) => '    ' + l).join('\n')}`);
  }
  return out.join('\n');
}

// A thread's whole context: the thread rules, the course persona, the one step, the lesson's Key terms and what is known
// about the learner. No outline, no other lessons, no history outside the thread.
// The answer key is left out of an ask/explain thread until the learner has answered (choice/short) or been graded (open).
export function buildThreadPrompt(course: Course, p: Progress, thread: Thread, step: Step, variant: string | null, buttons: string[] = []): string {
  const item = course.items.find((i) => i.id === thread.itemId)!;
  const attempts = readAttempts(p.id);
  const rubricIds = attempts.flatMap((a) => a.type === 'rubric' && a.gateId === item.id && a.stepId === step.id ? [a.assessmentId] : []);
  const answered = attempts.some((a) => (a.type === 'step' && a.itemId === item.id && a.stepId === step.id)
    || (a.type === 'grade' && rubricIds.includes(a.assessmentId)));
  const showKey = answered || (thread.mode !== 'ask' && thread.mode !== 'explain');
  const notes = lastNotes(p.id, MAX_NOTES);
  const known = knownTerms(p.id);
  return [
    ruleSections(['Tone', 'Offer choices', 'Grading', 'Corrections', 'Threads']),
    readCourseFile(course, 'tutor.md').trim(),
    [`# This thread`, `Mode: ${thread.mode}`, ...(course.category ? [`Category: ${course.category}`] : []), `Course language: ${englishName(course.language)}`, `Lesson: ${item.id} ${item.title}`,
      ...(thread.assessmentId ? [`Assessment id: ${thread.assessmentId}`] : []),
      `Pass mark: ${p.passMark} (no critical misconception allowed)`].join('\n'),
    `# The step\n${stepBlock(step, variant, showKey)}`,
    `# Buttons on the learner's screen now\n${buttons.map((b) => `- ${b}`).join('\n') || '- none'}\nWhen you tell the learner to press something, name only a button from this list, exactly as written. Never name any other button.`,
    `# Lesson key terms\n${lessonSection(course, item.file, 'Key terms') || 'none'}`,
    `# Grades in this lesson\n${lessonGrades(p.id, attempts, item.id, step.id, p.passMark) || 'none yet'}`,
    `# Learner\nKnown terms: ${known.join(', ') || 'none'}\nLearner notes (last ${MAX_NOTES}):\n${notes || '- none yet'}\nPast corrections (last ${MAX_CORRECTIONS}):\n${pastCorrections(p.id) || '- none yet'}`,
  ].join('\n\n');
}

// the header every lesson-level thread (week, drill) starts with
const lessonHeader = (course: Course, p: Progress, thread: Thread, item: { id: string; title: string }, extra: string[] = []) =>
  ['# This thread', `Mode: ${thread.mode}`, ...(course.category ? [`Category: ${course.category}`] : []), `Course language: ${englishName(course.language)}`,
    `Lesson: ${item.id} ${item.title}`, ...extra, `Pass mark: ${p.passMark} (no critical misconception allowed)`].join('\n');

// The one-shot that writes a lesson's Week review: the lesson, its grades and the weak points the app computed. The model never
// has to work out what was weak; it only explains and recommends.
export function buildWeekPrompt(course: Course, p: Progress, thread: Thread): string {
  const item = course.items.find((i) => i.id === thread.itemId)!;
  const steps = loadSteps(course, item)!;
  const attempts = readAttempts(p.id);
  const { weak, checks } = weekFacts(attempts, item.id, steps);
  const old = readWeekReviews(p.id)[item.id];
  const earlier = [...(old?.previous ?? []), ...(old?.drills ?? [])];
  const weakLines = [
    ...weak.map((w) => `- ${w.task} (step ${w.stepId}), "${w.name}": ${w.earned}/${w.max}${w.reasons.length ? ': ' + w.reasons.join('; ') : ''}`),
    ...checks.wrong.map((c) => `- Check "${c.title}" (step ${c.stepId}) was wrong first time: ${c.question}`),
  ];
  return [
    ruleSections(['Tone', 'Language', 'Week review']),
    readCourseFile(course, 'tutor.md').trim(),
    lessonHeader(course, p, thread, item),
    `# Lesson goal\n${lessonSection(course, item.file, 'Outcomes') || item.title}`,
    `# Lesson key terms\n${lessonSection(course, item.file, 'Key terms') || 'none'}`,
    `# Steps of this lesson (use these ids for "stepId")\n${steps.map((s) => `- ${s.id} (${s.type}): ${stepLabel(s)}`).join('\n')}`,
    `# Grades in this lesson\n${lessonGrades(p.id, attempts, item.id, '', p.passMark) || 'none'}`,
    `# Checks\n${checks.total ? `${checks.right} of ${checks.total} right first time` : 'none'}`,
    `# Weak points (the only ones to recommend and drill)\n${weakLines.join('\n') || 'none'}`,
    ...(earlier.length ? [`# Earlier drills (write different ones)\n${earlier.map((d) => `- ${d.weak}: ${d.task.replace(/\s+/g, ' ')}`).join('\n')}`] : []),
  ].join('\n\n');
}

// A practice drill's thread: the drill and its rubric, written with it. Drills never change grades.
export function buildDrillPrompt(course: Course, p: Progress, thread: Thread): string {
  const item = course.items.find((i) => i.id === thread.itemId)!;
  const review = readWeekReviews(p.id)[item.id];
  const drill = [...review.drills, ...(review.previous ?? [])].find((d) => d.id === thread.drillId)!;
  return [
    ruleSections(['Tone', 'Language', 'Week review']),
    readCourseFile(course, 'tutor.md').trim(),
    lessonHeader(course, p, thread, item, [`Drill: ${drill.id}`]),
    `# The drill\nWeak point: ${drill.weak}\nTask:\n${drill.task}\nRubric (the drill is graded on exactly these items):\n${drill.rubric.map((r) => `- ${r.name} ${r.max}`).join('\n')}`,
    `# Lesson key terms\n${lessonSection(course, item.file, 'Key terms') || 'none'}`,
  ].join('\n\n');
}
