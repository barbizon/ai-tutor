import { parseDocument, stringify } from 'yaml';
import { writeFile, readFile, proposeOutline } from '../builder-tools.ts';
import type { Outline } from '../builds.ts';
import { draftRoot, getBuild } from '../builds.ts';
import { loadCourse } from '../courses.ts';
import { getThread, readAttempts, readWeekReviews } from '../enrollment.ts';
import type { RubricItem } from '../grading.ts';
import { recordDrillGrade, recordGrade } from '../tools.ts';
import type { EngineRunner, TurnOptions } from './types.ts';

// Stands in for the tutor's record_grade call in a grade thread: "SCORE=n" in the message sets the total (default 100),
// "CRITICAL" marks a critical misconception, "NOGRADE" records no grade (an answer the tutor refuses to grade). Deductions go on the rubric items in order, never beyond an item's maximum.
function fakeGrade(o: TurnOptions): void {
  const id = o.systemPrompt.match(/^Assessment id: (\S+)/m)?.[1];
  const rubric = readAttempts(o.enrollmentId).find((a) => a.type === 'rubric' && a.assessmentId === id);
  if (!id || rubric?.type !== 'rubric' || o.message.includes('NOGRADE')) return;
  recordGrade(o.enrollmentId, { assessmentId: id, items: fakeDeductions(rubric.items, o.message), critical: o.message.includes('CRITICAL'), feedback: 'fake feedback' });
}

// the same SCORE=n / NOGRADE messages grade a Week review drill (a drill thread has no assessment id: its rubric is the drill's)
function fakeDrillGrade(o: TurnOptions): void {
  const t = o.threadId ? getThread(o.enrollmentId, o.threadId) : null;
  const drill = t && readWeekReviews(o.enrollmentId)[t.itemId]?.drills.find((d) => d.id === t.drillId);
  if (!drill || o.message.includes('NOGRADE')) return;
  recordDrillGrade(o.enrollmentId, { items: fakeDeductions(drill.rubric, o.message), feedback: 'fake drill feedback' }, o.threadId);
}

function fakeDeductions(rubric: RubricItem[], message: string) {
  let left = 100 - Number(message.match(/SCORE=(\d+)/)?.[1] ?? 100);
  return rubric.map((i) => {
    const points = Math.min(left, i.max);
    left -= points;
    return { name: i.name, deductions: points ? [{ reason: 'fake deduction', points }] : [] };
  });
}

// ---- Week review one-shot (system prompt has "Mode: week"): valid JSON for the lesson's steps and weak points ----

// a test sets `bad` to n: the next n week replies are not JSON
export const fakeWeek = { bad: 0 };

function fakeWeekReply(prompt: string): string {
  if (fakeWeek.bad > 0) { fakeWeek.bad--; return 'Sorry, here is the review in words only.'; }
  const ids = [...prompt.matchAll(/^- (\S+) \((?:explain|example|choice|short|open)\)/gm)].map((m) => m[1]);
  const weak = prompt.match(/^# Weak points.*\n(.*)/m)?.[1] ?? 'none';
  const drill = (n: number) => ({ weak: `Weak point ${n}`, task: `Write 6 lines about weak point ${n}.`, rubric: [{ name: 'Accuracy', max: 60 }, { name: 'Clarity', max: 40 }] });
  return JSON.stringify({
    summary: 'A fake week summary. You covered the basics and did fine.',
    recommendations: weak === 'none' ? [] : ids.slice(0, 2).map((stepId, i) => ({ weak: `Weak point ${i + 1}`, todo: 'Re-read the step and try again.', stepId })),
    drills: weak === 'none' ? [] : [drill(1), drill(2)],
  });
}

// ---- course builder mode (system prompt starts with "# Course builder") ----

// "LESSONS=n" in the build description makes n lessons in the one module (default 2)
const fakeLessons = (description: string) => {
  const names = ['Lesson one', 'Lesson two'], goals = ['First thing', 'Second thing'];
  const n = Number(description.match(/LESSONS=(\d+)/)?.[1] ?? 2);
  return Array.from({ length: n }, (_, i) => ({ id: `l${i + 1}`, title: names[i] ?? `Lesson ${i + 1}`, goal: goals[i] ?? `Thing ${i + 1}`, gate: false }));
};

const fakeOutline = (title: string, description: string): Outline => ({
  id: 'x', title, description: 'A fake course.', audience: 'Everyone', category: '', language: 'en', style: 'practical', defaultPassMark: 80, icon: '📘', color: '#336699',
  modules: [{ id: 'm1', title: 'Module one', goal: 'Learn the basics', lessons: fakeLessons(description),
  exam: { id: 'x1', title: 'Exam one', rubricSplit: { a: 50, b: 50 } } }],
});

const goodSteps = stringify({ steps: [
  { id: 's1', type: 'explain', title: 'Idea', body: 'Something to know.' },
  { id: 's2', type: 'choice', question: 'Pick one', options: [{ key: 'A', text: 'Right' }, { key: 'B', text: 'Wrong' }], answer: 'A', why: 'Because.' },
] });
const badSteps = goodSteps.replace('answer: A', 'answer: Z');

// writes the files of one unit; `bad` makes lesson l2 carry a steps file the validator rejects, `fixing` gives it a good one
function fakeWriteUnit(bid: string, unit: string, how: 'bad' | 'fixing' | 'plain'): void {
  const b = getBuild(bid)!;
  if (b.kind === 'translate') {         // a visible trace of the translation, ids and structure untouched
    const course = loadCourse(b.courseId, draftRoot(bid));
    const mark = (file: string) => writeFile(bid, { path: file, content: readFile(bid, { path: file }).text.replace(/\n*(<!-- translated -->\n?)?$/, '\n<!-- translated -->\n') });
    if (unit === 'course') {
      const doc = parseDocument(readFile(bid, { path: 'course.yaml' }).text);
      doc.set('title', `${course.title} [${b.language}]`);
      writeFile(bid, { path: 'course.yaml', content: String(doc) });
    } else mark(course.items.find((i) => i.id === unit)!.file);
    return;
  }
  if (unit === 'course') {
    const o = b.outline!;
    const file = (m: string, name: string) => `modules/${m}/${name}`;
    writeFile(bid, { path: 'course.yaml', content: stringify({
      id: b.courseId, title: o.title, description: o.description, audience: o.audience, category: o.category, language: o.language, style: o.style, defaultPassMark: o.defaultPassMark,
      icon: o.icon, color: o.color,
      modules: o.modules.map((m) => ({ id: m.id, title: m.title, file: file(m.id, 'module.md'),
        lessons: m.lessons.map((l) => ({ id: l.id, title: l.title, file: file(m.id, `${l.id}.md`), gate: l.gate })),
        ...(m.exam ? { exam: { id: m.exam.id, title: m.exam.title, file: file(m.id, 'exam.md'), rubricSplit: m.exam.rubricSplit } } : {}) })),
    }) });
    writeFile(bid, { path: 'tutor.md', content: '# Tutor persona\n\nFriendly.\n' });
    for (const m of o.modules) {
      writeFile(bid, { path: file(m.id, 'module.md'), content: `# ${m.title}\n\n${m.goal}\n` });
      if (m.exam) writeFile(bid, { path: file(m.id, 'exam.md'), content: `# ${m.exam.title}\n` });
    }
    return;
  }
  const item = loadCourse(b.courseId, draftRoot(bid)).items.find((i) => i.id === unit)!;
  if (b.kind === 'revise') {          // a small valid change, so the review has a diff to show
    const md = readFile(bid, { path: item.file }).text;
    if (how !== 'fixing' && !md.includes('(revised)')) writeFile(bid, { path: item.file, content: md.trimEnd() + '\n\n## Worked example (revised)\nA short example added from learner evidence.\n' });
    return;
  }
  const steps = item.file.replace(/\.md$/, '') + '.steps.yaml';
  if (b.outline) writeFile(bid, { path: item.file, content: `# ${item.title}\n\n## Key terms (teach before asking)\n- **Idea**: a thing. Example: this one.\n` });
  if (unit !== 'l2' || !b.outline || how === 'fixing') writeFile(bid, { path: steps, content: goodSteps });
  if (unit === 'l2' && how === 'bad') writeFile(bid, { path: steps, content: badSteps });
}

async function runFakeBuilder(o: TurnOptions): Promise<{ ok: boolean; sessionId: string | null }> {
  const bid = o.enrollmentId;
  const b = getBuild(bid)!;
  const mode = (o.message.match(/^Mode: (\w+)/m) ?? o.systemPrompt.match(/^Mode: (\w+)/m))?.[1];   // interview keeps it in its system prompt
  const say = (t: string) => o.onEvent({ type: 'text', delta: t });
  o.onEvent({ type: 'session', id: 'fake-1' });
  if (mode === 'interview') {
    // SLOW in the learner's message pauses the interview turn so a test can stop it
    if (o.message.includes('SLOW')) {
      await new Promise((r) => { setTimeout(r, 300); o.signal.addEventListener('abort', r, { once: true }); });
      if (o.signal.aborted) return { ok: false, sessionId: o.sessionId };
    }
    if (o.message.includes('OUTLINE')) {
      proposeOutline(bid, { outline: fakeOutline(b.title, b.description) });
      o.onEvent({ type: 'tool', name: 'propose_outline' });
      say('Outline: one module, two lessons, one exam.\n\n[[choices: Looks good | Change something]]');
    } else {
      say('(fake builder) How long should it be?\n\n[[choices: Short | Long]]');
    }
  } else {
    // SLOW pauses so a test can stop generation mid-run
    if (b.description.includes('SLOW')) {
      await new Promise((r) => { setTimeout(r, 300); o.signal.addEventListener('abort', r, { once: true }); });
      if (o.signal.aborted) return { ok: false, sessionId: o.sessionId };
    }
    if (mode === 'fix') {
      const ids = b.outline ? ['course', ...b.outline.modules.flatMap((m) => m.lessons.map((l) => l.id))]
        : loadCourse(b.courseId, draftRoot(bid)).items.filter((i) => i.kind === 'lesson').map((i) => i.id);
      for (const id of ids) fakeWriteUnit(bid, id, 'fixing');
      for (const c of b.comments ?? []) {               // leave a visible trace of every comment in its file
        const note = c.text.replace(/\s+/g, ' ');
        if (c.path.endsWith('.md')) writeFile(bid, { path: c.path, content: readFile(bid, { path: c.path }).text.trimEnd() + `\n<!-- fixed: ${note} -->\n` });
        else if (c.path.endsWith('.yaml')) writeFile(bid, { path: c.path, content: readFile(bid, { path: c.path }).text.trimEnd() + `\n# fixed: ${note}\n` });
      }
      say('(fake builder) fixed.');
    } else {
      const unit = o.message.match(/^Unit: (\S+)/m)![1];
      fakeWriteUnit(bid, unit, b.description.includes('BADUNIT') ? 'bad' : 'plain');
      say(`(fake builder) wrote ${unit}.`);
    }
  }
  o.onEvent({ type: 'usage', input: 10, written: 0, cached: 0, output: 5 });
  return { ok: true, sessionId: 'fake-1' };
}

// the model of every call, so a test can see which one a turn asked for
export const fakeModels: (string | undefined)[] = [];
// the system prompt and message of every call
export const fakeInputs: { systemPrompt: string; message: string }[] = [];

export const runFake: EngineRunner = async (o) => {
  fakeModels.push(o.model);
  fakeInputs.push({ systemPrompt: o.systemPrompt, message: o.message });
  if (o.systemPrompt.startsWith('# Course builder')) return runFakeBuilder(o);
  o.onEvent({ type: 'session', id: 'fake-1' });
  if (o.message.includes('FAIL')) {
    o.onEvent({ type: 'error', message: 'fake engine failure' });
    return { ok: false, sessionId: o.sessionId };
  }
  const mode = o.systemPrompt.match(/^Mode: (\w+)/m)?.[1];
  if (mode === 'drill') fakeDrillGrade(o); else if (mode !== 'week') fakeGrade(o);
  const reply = mode === 'week' ? fakeWeekReply(o.systemPrompt) : `(fake tutor) you said: ${o.message.includes('ECHO') ? o.message : o.message.slice(-60)}\n\n[[choices: Continue | Show me an example first | I have a question]]`;
  const third = Math.ceil(reply.length / 3);
  for (let i = 0; i < 3; i++) {
    // SLOW pauses after the first chunk so a test can stop the turn mid-stream
    if (i === 1 && o.message.includes('SLOW')) {
      await new Promise((r) => { setTimeout(r, 300); o.signal.addEventListener('abort', r, { once: true }); });
      if (o.signal.aborted) return { ok: false, sessionId: o.sessionId };
    }
    o.onEvent({ type: 'text', delta: reply.slice(i * third, (i + 1) * third) });
  }
  o.onEvent({ type: 'usage', input: 10, written: 0, cached: 0, output: 5 });
  return { ok: true, sessionId: 'fake-1' };
};
