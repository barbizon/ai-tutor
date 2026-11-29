import fs from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';
import { ROOT, coursesDir, dataDir } from './paths.ts';
import { loadCourse } from './courses.ts';
import type { Course } from './courses.ts';
import { englishName } from './languages.ts';
import type { Language } from './languages.ts';
import type { Message } from './enrollment.ts';
import { BUILDER_TOOL_NAMES } from './builder-tools.ts';
import {
  appendBuildMessage, buildDir, createBuild, draftRoot, getBuild, readDraftTexts, saveBuild, saveLastFix,
} from './builds.ts';
import type { Build, BuildComment, Unit } from './builds.ts';
import { outOfCredits } from './credits.ts';
import type { Tokens } from './credits.ts';
import { recordUsage } from './usage.ts';
import { getUser } from './users.ts';
import { getRunner } from './engines/index.ts';
import type { EngineEvent } from './engines/types.ts';
import { abortRun, runGuarded } from './session.ts';
import { stepsFile } from './steps.ts';
import { lessonInsights, lessonInsightsText } from './insights.ts';
import { commentsOf } from './feedback.ts';
import { validateCourse } from './validate.ts';
import { saveEstimate } from './estimates.ts';
import { hasPdf, materialsDir, materialsPrompt } from './materials.ts';

export const BUILD_FIX_ROUNDS = 2;
export const BUILD_PARALLEL_UNITS = 3;

type Mode = 'interview' | 'unit' | 'fix';

const loops = new Map<string, Promise<void>>();       // the running generation loop of a build
const runningUnits = new Map<string, Set<string>>();  // build id -> units with a live guard (key `${bid}:${unitId}`)

const now = () => new Date().toISOString();
const text = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const draftCourse = (b: Build): Course | null => {
  try { return loadCourse(b.courseId, draftRoot(b.id)); } catch { return null; }
};

// bold term names of a lesson's "## Key terms" section
function keyTerms(md: string): string[] {
  const start = md.search(/^## Key terms/m);
  if (start < 0) return [];
  const lines = md.slice(start).split('\n').slice(1);
  const end = lines.findIndex((l) => l.startsWith('## '));
  return [...(end < 0 ? lines : lines.slice(0, end)).join('\n').matchAll(/^- \*\*(.+?)\*\*/gm)].map((m) => m[1]);
}

// the quality example every lesson prompt carries (skipped when the example course is not there)
function qualityExample(): string {
  const base = 'courses/ai-native-architect/modules/01-systems-thinking/w01-architecture-fundamentals';
  if (!fs.existsSync(path.join(ROOT, base + '.md'))) return '';
  return `## Quality example: a finished lesson and its steps file\n\n### Lesson file\n\n${text(base + '.md')}\n\n### Steps file\n\n${text(base + '.steps.yaml')}`;
}

// the outline titles and goals of all earlier lessons, plus the Key terms of those already written
function earlierLessons(b: Build, lessonId: string): string {
  if (!b.outline) return '';
  const course = draftCourse(b);
  const lines: string[] = [];
  for (const l of b.outline.modules.flatMap((m) => m.lessons)) {
    if (l.id === lessonId) break;
    const item = course?.items.find((i) => i.id === l.id);
    const file = item && path.join(course!.dir, item.file);
    const terms = file && fs.existsSync(file) ? keyTerms(fs.readFileSync(file, 'utf8')) : [];
    lines.push(`- ${l.id}: ${l.title}. Goal: ${l.goal}. Key terms: ${terms.join(', ') || (file && fs.existsSync(file) ? 'none' : 'not written yet')}`);
  }
  return lines.length ? `## Earlier lessons (do not re-teach their terms)
${lines.join('\n')}
Lessons are written several at a time, so some of them may not be written yet. You may assume the learner knows what the goals of
the earlier lessons teach, and the Key terms listed for the written ones. Do not use any other term without defining it.` : '';
}

const INTERVIEW = `## Your task now: interview
Ask only what changes the course, 1-2 questions per message (audience and level, depth style deep or practical, size, hands-on needs, pass mark).
Size the course to the topic and the learner. Recommend the smallest course that reaches the outcomes and say why in one line
(a narrow skill such as long division for kids: about 4-8 short lessons). When you offer size choices, put the recommended option first
and label it "(recommended)"; never make a much bigger option the default.
End every message that waits for the owner with one line \`[[choices: A | B | C]]\` (2-4 short options).
When the domain needs current facts, research with WebSearch and save the findings with \`write_notes\`.
When you know enough, call \`propose_outline\` (style, pass mark, modules, lessons with one-line goals, an exam per module with its rubricSplit
summing to 100) and summarise it in at most 8 lines. If the owner asks for changes, discuss briefly and call \`propose_outline\` again.`;

// What differs per unit goes in the message, not the system prompt: the system prompt is byte-identical for every
// unit and fix call of a build, so the CLI writes its big static parts to the prompt cache once.
function unitTask(b: Build, unitId: string): string {
  if (b.kind === 'translate') return translateTask(b, unitId);
  if (b.kind === 'revise') {
    const course = draftCourse(b)!;
    const item = course.items.find((i) => i.id === unitId)!;
    const rel = path.relative(course.dir, stepsFile(course, item));
    const read = (f: string) => fs.existsSync(path.join(course.dir, f)) ? fs.readFileSync(path.join(course.dir, f), 'utf8') : '(none)';
    const evidence = path.join(buildDir(b.id), 'insights.md');
    return [`## Your task now: revise lesson ${item.id} (${item.title}) of course ${course.title}
Learners' real runs showed the problems below. Rewrite the lesson file \`${item.file}\` and its steps file \`${rel}\` so they fix them.
- Keep the lesson id and its item ids. Do not change any other file.
- Keep the step ids that learners already answered (the ids named below and every other existing id), unless a fix really needs a new step: then add one with a new id, or remove one only when merging it.
- Change only what the evidence points at; leave steps that worked as they are.`,
      fs.existsSync(evidence) ? fs.readFileSync(evidence, 'utf8') : '',
      `### Current lesson file ${item.file}\n\n${read(item.file)}`, `### Current steps file ${rel}\n\n${read(rel)}`,
      'Then call `validate`.'].filter(Boolean).join('\n\n');
  }
  if (!b.outline) {
    // fill-steps: the lesson exists, only its steps file is missing
    const course = draftCourse(b)!;
    const item = course.items.find((i) => i.id === unitId)!;
    const rel = path.relative(course.dir, stepsFile(course, item));
    return [`## Your task now\nWrite only the steps file \`${rel}\` for lesson ${item.id} (${item.title}) of course ${course.title}. Do not change any other file.\nThe lesson file ${item.file} is:\n\n${fs.readFileSync(path.join(course.dir, item.file), 'utf8')}`,
      'Then call `validate`.'].join('\n\n');
  }
  if (unitId === 'course') {
    return `## Your task now: unit "course"
Write course.yaml (from the outline exactly: ids, titles, category, language, style, pass mark, icon, color, every module, lesson and exam with its file path and rubricSplit),
tutor.md, placement.md (only for style deep), the module.md of every module and the exam.md of every exam. Do not write lesson files.
Then call \`validate\`; errors about lesson files not yet written are expected, fix all others.`;
  }
  const module = b.outline.modules.find((m) => m.lessons.some((l) => l.id === unitId))!;
  const lesson = module.lessons.find((l) => l.id === unitId)!;
  return [`## Your task now: lesson ${lesson.id}\nModule goal: ${module.goal}\nLesson: ${lesson.title}. Goal: ${lesson.goal}. Gated: ${lesson.gate}.\n` +
    'Write the lesson file and its steps file (<lesson file without .md>.steps.yaml) at the paths course.yaml gives, then call `validate`.',
    earlierLessons(b, lesson.id)].filter(Boolean).join('\n\n');
}

// translate builds: the draft is a copy of the source course, each unit rewrites its files in place (rules: "Translating" in builder-rules.md)
function translateTask(b: Build, unitId: string): string {
  const course = draftCourse(b)!;
  const language = englishName(b.language);
  const read = (f: string) => fs.readFileSync(path.join(course.dir, f), 'utf8');
  if (unitId === 'course') {
    const files = ['course.yaml', 'tutor.md', 'placement.md', ...course.modules.map((m) => m.file), ...course.items.filter((i) => i.kind === 'exam').map((i) => i.file)]
      .filter((f) => fs.existsSync(path.join(course.dir, f)));
    return `## Your task now: translate unit "course" into ${language}
Translate these files in place (read each with \`read_file\`, write it back with \`write_file\`): ${files.join(', ')}.
In course.yaml translate the title, description, audience, category and every module, lesson and exam title; keep \`id\` = ${course.id}, \`language: ${b.language}\` and \`translatedFrom: ${b.sourceCourseId}\` exactly as they are.
Do not touch lesson files or steps files. Then call \`validate\`; errors about other units are not yours.`;
  }
  const item = course.items.find((i) => i.id === unitId)!;
  const steps = path.relative(course.dir, stepsFile(course, item));
  const hasSteps = fs.existsSync(path.join(course.dir, steps));
  return [`## Your task now: translate lesson ${item.id} into ${language}
Rewrite the lesson file \`${item.file}\`${hasSteps ? ` and its steps file \`${steps}\`` : ''} in ${language}, in place. Do not change any other file. Then call \`validate\`.`,
    `### Current lesson file ${item.file}\n\n${read(item.file)}`, hasSteps ? `### Current steps file ${steps}\n\n${read(steps)}` : ''].filter(Boolean).join('\n\n');
}

const FIX_TASK = '## Your task now: fix\nThe message lists the validator errors and the owner\'s comments per file. Change only what the errors and the comments ask. Keep every step, lesson and module id. Then call `validate`.';

// the system prompt of every unit and fix call of a build: static parts only
export function buildSystemPrompt(b: Build, mode: Mode): string {
  const head = [text('platform/builder-rules.md'),
    `## This build\n${mode === 'interview' ? 'Mode: interview\n' : ''}Course id: ${b.courseId}\nTitle: ${b.title}\nCategory: ${b.category}\nLanguage: ${englishName(b.language)} (${b.language})\nDescription: ${b.description || '(none: the owner gave materials instead)'}`, materialsPrompt(b)].filter(Boolean);
  if (mode === 'interview') return [...head, INTERVIEW].join('\n\n');
  const notes = path.join(buildDir(b.id), 'research.md');
  return [...head, `## Course format (the contract your files must follow)\n\n${text('docs/course-format.md')}`, b.kind === 'translate' ? '' : qualityExample(),
    b.outline ? `## Approved outline\n${JSON.stringify(b.outline, null, 2)}` : '',
    fs.existsSync(notes) ? `## Research notes\n${fs.readFileSync(notes, 'utf8')}` : ''].filter(Boolean).join('\n\n');
}

// the start of the message of a unit or fix call: the mode, the unit and (when `task`) what to do
export function buildTaskMessage(b: Build, mode: Exclude<Mode, 'interview'>, unitId?: string, task = true): string {
  const head = `Mode: ${mode}\n${unitId ? `Unit: ${unitId}\n` : ''}`;
  if (!task) return `${head}\n`;
  return `${head}\n${mode === 'fix' ? FIX_TASK : unitTask(b, unitId!)}\n\n`;
}

type Call = { ok: boolean; sessionId: string | null; text: string; error: string | null };

function addUsage(bid: string, u: Tokens): void {
  const b = getBuild(bid);
  if (!b) return;
  b.usage = { input: b.usage.input + u.input + u.written, cached: b.usage.cached + u.cached, output: b.usage.output + u.output };
  saveBuild(b);
}

async function callEngine(b: Build, mode: Mode, unitId: string | undefined, message: string, sessionId: string | null,
                          signal: AbortSignal, onEvent: (e: EngineEvent) => void): Promise<Call> {
  let reply = '';
  let error: string | null = null;
  const usage = { input: 0, written: 0, cached: 0, output: 0 };
  const r = await getRunner('claude')({
    enrollmentId: b.id, cwd: buildDir(b.id), systemPrompt: buildSystemPrompt(b, mode), message, model: b.model, sessionId, signal,
    mcp: { name: 'builder', script: `${ROOT}/src/builder-mcp.ts`, tools: BUILDER_TOOL_NAMES,
      env: { BUILD_ID: b.id, AI_TUTOR_DATA: dataDir(), AI_TUTOR_COURSES: coursesDir() } },
    builtinTools: ['WebSearch', 'WebFetch'], ...(hasPdf(b) ? { readDirs: [materialsDir(b.id)] } : {}),
    onEvent: (e) => {
      if (e.type === 'text') reply += e.delta;
      if (e.type === 'error') error = e.message;
      if (e.type === 'usage') { usage.input += e.input; usage.written += e.written; usage.cached += e.cached; usage.output += e.output; }
      onEvent(e);
    },
  });
  addUsage(b.id, usage);
  recordUsage(b.userId, b.model, usage, { courseId: b.courseId, buildId: b.id, kind: 'build', ...(unitId && unitId !== 'course' ? { itemId: unitId } : {}) });
  return { ok: r.ok, sessionId: r.sessionId, text: reply, error };
}

export function interviewTurn(bid: string, learnerText: string | null, onEvent: (e: EngineEvent) => void): Promise<void> {
  return runGuarded(bid, async (signal) => {
    const b = getBuild(bid)!;
    const opening = 'Start the interview now: ask your first question, or propose the outline if the description is enough.';
    if (learnerText !== null) appendBuildMessage(bid, { role: 'learner', text: learnerText, at: now() });
    const r = await callEngine(b, 'interview', undefined, learnerText ?? opening, b.session, signal, onEvent);
    const msg = (m: Omit<Message, 'at'>) => appendBuildMessage(bid, { ...m, at: now() });
    if (signal.aborted) {
      if (r.text) msg({ role: 'tutor', text: r.text + ' …(stopped)' });
      return;
    }
    if (r.text) msg({ role: 'tutor', text: r.text });
    if (!r.ok) msg({ role: 'system', text: r.error ?? 'The builder engine failed.' });
    if (r.ok && r.sessionId) {
      const cur = getBuild(bid)!;          // propose_outline may have changed the build during the turn
      cur.session = r.sessionId;
      saveBuild(cur);
    }
  });
}

// errors that belong to a unit: "<unit>:" lines for a lesson; for `course` everything not tied to a lesson
function unitErrors(b: Build, unitId: string): string[] {
  const { errors } = validateCourse(b.courseId, draftRoot(b.id));
  const lessonIds = b.units.map((u) => u.id).filter((id) => id !== 'course');
  if (unitId !== 'course') return errors.filter((e) => e.startsWith(`${unitId}:`));
  return errors.filter((e) => !lessonIds.some((id) => e.startsWith(`${id}:`)));
}

function setUnit(bid: string, unitId: string, patch: Partial<Unit>): void {
  const b = getBuild(bid);
  const u = b?.units.find((x) => x.id === unitId);
  if (!b || !u) return;
  Object.assign(u, patch);
  saveBuild(b);
}

const fixMessage = (errors: string[]) => `Fix these errors:\n${errors.map((e) => `- ${e}`).join('\n')}`;

function fixWithCommentsMessage(errors: string[], comments: BuildComment[]): string {
  const parts: string[] = [];
  if (errors.length) parts.push(fixMessage(errors));
  if (comments.length) {
    const byFile = new Map<string, string[]>();
    for (const c of comments) byFile.set(c.path, [...(byFile.get(c.path) ?? []), c.text]);
    parts.push(`The owner's comments, per file:\n${[...byFile].map(([p, texts]) => `### ${p}\n${texts.map((t) => `- ${t.replace(/\n/g, '\n  ')}`).join('\n')}`).join('\n\n')}`);
  }
  parts.push(`Rules: change only what the errors and the comments ask. Keep every step, lesson and module id. Then call \`validate\`.`);
  return parts.join('\n\n');
}

async function runUnit(bid: string, unitId: string): Promise<void> {
  const key = `${bid}:${unitId}`;
  const live = runningUnits.get(bid) ?? new Set<string>();
  runningUnits.set(bid, live);
  live.add(key);
  try {
    setUnit(bid, unitId, { status: 'running', errors: undefined });
    let message = `Write unit ${unitId} now.`;
    let first = true;
    let session: string | null = null;
    for (let round = 0; ; round++) {
      if (getBuild(bid)?.phase !== 'generating') return setUnit(bid, unitId, { status: 'todo' });   // stopped
      let r!: Call;
      await runGuarded(key, async (signal) => {
        const cur = getBuild(bid)!;
        // the first call carries the task; a resumed session already has it, so it only gets the mode and the unit
        r = await callEngine(cur, 'unit', unitId, buildTaskMessage(cur, 'unit', unitId, first) + message, session, signal, () => {});
      });
      const b = getBuild(bid);
      if (!b) return;                                   // deleted meanwhile
      if (b.phase !== 'generating') return setUnit(bid, unitId, { status: 'todo' });      // stopped
      if (!r.ok) return setUnit(bid, unitId, { status: 'failed', errors: [r.error ?? 'The builder engine failed.'] });
      session = r.sessionId;
      first = false;
      const errors = unitErrors(b, unitId);
      if (!errors.length) return setUnit(bid, unitId, { status: 'done' });
      if (round === BUILD_FIX_ROUNDS) return setUnit(bid, unitId, { status: 'failed', errors });
      message = fixMessage(errors);
    }
  } finally {
    live.delete(key);
    if (!live.size) runningUnits.delete(bid);
  }
}

// the course unit alone first (lessons need course.yaml), then the lessons BUILD_PARALLEL_UNITS at a time in outline order
async function generate(bid: string): Promise<void> {
  const todo = getBuild(bid)!.units.filter((u) => u.status !== 'done').map((u) => u.id);
  const first = todo.filter((id) => id === 'course');
  const queue = todo.filter((id) => id !== 'course');
  // the owner's paying wallet ran out of credits: pause like Stop; resume is refused until there are credits again
  const canGo = () => {
    const b = getBuild(bid);
    if (b?.phase !== 'generating') return false;
    const owner = getUser(b.userId);
    if (owner && outOfCredits(owner)) { b.phase = 'stopped'; saveBuild(b); return false; }
    return true;
  };
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      if (!canGo()) return;
      await runUnit(bid, id);
    }
  };
  if (first.length && canGo()) await runUnit(bid, 'course');
  await Promise.all(Array.from({ length: BUILD_PARALLEL_UNITS }, worker));
  const b = getBuild(bid);
  if (b?.phase === 'generating') {
    b.phase = 'review';
    saveBuild(b);
  }
}

// fire and forget: units run in the background, even when nobody is watching
export function startGeneration(bid: string): void {
  if (loops.has(bid)) return;
  loops.set(bid, generate(bid).finally(() => { loops.delete(bid); }));
}

// generating: pause (every aborted unit goes back to todo); interview/outline: end the running turn
export async function stopBuild(bid: string): Promise<void> {
  const b = getBuild(bid);
  if (b?.phase === 'generating') {
    b.phase = 'stopped';
    saveBuild(b);
  }
  await Promise.all([abortRun(bid), ...[...(runningUnits.get(bid) ?? [])].map((key) => abortRun(key))]);
  await loops.get(bid);
}

export function fixAll(bid: string, onEvent: (e: EngineEvent) => void): Promise<void> {
  return runGuarded(bid, async (signal) => {
    const b = getBuild(bid)!;
    const errors = validateCourse(b.courseId, draftRoot(bid)).errors;
    const sent = b.comments ?? [];
    if (!errors.length && !sent.length) return;
    const before = readDraftTexts(bid);
    await callEngine(b, 'fix', undefined, buildTaskMessage(b, 'fix') + fixWithCommentsMessage(errors, sent), null, signal, onEvent);
    if (signal.aborted) return;
    saveLastFix(bid, before);
    const cur = getBuild(bid)!;
    cur.resolvedComments = [...(cur.resolvedComments ?? []), ...(cur.comments ?? []).slice(0, sent.length)];
    cur.comments = (cur.comments ?? []).slice(sent.length);
    for (const u of cur.units) {
      const left = unitErrors(cur, u.id);
      u.status = left.length ? 'failed' : 'done';
      u.errors = left.length ? left : undefined;
    }
    saveBuild(cur);
  });
}

function move(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
  fs.rmSync(from, { recursive: true, force: true });
}

export function publishBuild(bid: string): { courseId: string } | { errors: string[] } {
  const b = getBuild(bid)!;
  const { errors } = validateCourse(b.courseId, draftRoot(bid));
  if (errors.length) return { errors };
  const target = path.join(coursesDir(), b.courseId);
  const fresh = b.kind === 'new' || b.kind === 'translate';
  if (fresh && fs.existsSync(target)) return { errors: [`courses/${b.courseId} already exists`] };
  if (!fresh) move(target, path.join(buildDir(bid), 'previous', b.courseId));
  move(path.join(draftRoot(bid), b.courseId), target);
  saveEstimate(b.courseId);
  b.phase = 'published';
  saveBuild(b);
  return { courseId: b.courseId };
}

// a build whose draft is a copy of the course and whose units are the lessons without a steps file
export function startFillSteps(courseId: string, model: string, userId: string): Build {
  const course = loadCourse(courseId);
  const b = createBuild({ kind: 'fill-steps', title: course.title, description: `Add the missing steps files to ${course.title}`, category: course.category, language: course.language, model, courseId, userId });
  fs.cpSync(course.dir, path.join(draftRoot(b.id), courseId), { recursive: true });
  b.units = course.items.filter((i) => i.kind === 'lesson' && !fs.existsSync(stepsFile(course, i))).map((i): Unit => ({ id: i.id, status: 'todo' }));
  b.phase = 'generating';
  saveBuild(b);
  startGeneration(b.id);
  return b;
}

// a build whose draft is a copy of the course and whose single unit is the lesson to rewrite from its insights
export function startRevise(courseId: string, itemId: string, model: string, userId: string): Build {
  const course = loadCourse(courseId);
  const item = course.items.find((i) => i.id === itemId)!;
  const b = createBuild({ kind: 'revise', title: `${course.title} — ${item.title}`, description: `Improve lesson ${item.title} from learner insights`, category: course.category, language: course.language, model, courseId, itemId, userId });
  fs.cpSync(course.dir, path.join(draftRoot(b.id), courseId), { recursive: true });
  const lesson = lessonInsights(courseId, itemId);
  const said = commentsOf(courseId).filter((c) => c.itemId === itemId)
    .map((c) => `- ${c.stepId ? `step ${c.stepId}` : 'whole lesson'}: ${c.text.replace(/\n/g, ' ')}`);
  fs.writeFileSync(path.join(buildDir(b.id), 'insights.md'),
    [lesson ? lessonInsightsText(lesson) : '', said.length ? `## Learner comments on this lesson\n${said.join('\n')}` : ''].filter(Boolean).join('\n\n'));
  b.units = [{ id: itemId, status: 'todo' }];
  b.phase = 'generating';
  saveBuild(b);
  startGeneration(b.id);
  return b;
}

// a build whose draft is a copy of the source course under a new id, language and `translatedFrom`;
// units: the course files, then one per lesson
export function startTranslate(source: Course, language: Language, model: string, userId: string): Build {
  const courseId = `${source.id}-${language}`;
  const b = createBuild({ kind: 'translate', title: source.title, description: `Translate ${source.title} into ${englishName(language)}`, category: source.category, language, model, courseId, sourceCourseId: source.id, userId });
  const dir = path.join(draftRoot(b.id), courseId);
  fs.cpSync(source.dir, dir, { recursive: true });
  const manifest = path.join(dir, 'course.yaml');
  const doc = parseDocument(fs.readFileSync(manifest, 'utf8'));      // a document keeps the file's comments and key order
  doc.set('id', courseId);
  doc.set('language', language);
  doc.set('translatedFrom', source.id);
  fs.writeFileSync(manifest, String(doc));
  b.units = [{ id: 'course', status: 'todo' }, ...source.items.filter((i) => i.kind === 'lesson').map((i): Unit => ({ id: i.id, status: 'todo' }))];
  b.phase = 'generating';
  saveBuild(b);
  startGeneration(b.id);
  return b;
}
