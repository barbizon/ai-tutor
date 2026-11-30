import { loadCourse, readCourseFile } from './courses.ts';
import type { Course } from './courses.ts';
import { computeResult, isPass, validateRubric } from './grading.ts';
import type { Deduction, Result, RubricItem } from './grading.ts';
import {
  appendAttempt, appendCorrection, appendDrill, appendNote, appendParked, appendRecap, getProgress, getThread, readAttempts, readDrills, readMessages, readWeekReviews, saveProgress, writeCheckpoint,
} from './enrollment.ts';
import { CAUSES } from './enrollment.ts';
import type { AttemptRecord, Cause, Progress } from './enrollment.ts';

export const TOOL_NAMES = [
  'publish_rubric', 'record_grade', 'correct_grade', 'advance', 'save_checkpoint', 'note_learner', 'read_course',
  'log_correction', 'park_question', 'record_drill_grade',
];

export type ToolResult = { ok: boolean; text: string };
type GradeItems = { name: string; deductions: Deduction[] }[];

const ok = (text: string): ToolResult => ({ ok: true, text });
const no = (text: string): ToolResult => ({ ok: false, text });

type Rubric = Extract<AttemptRecord, { type: 'rubric' }>;
type Scored = { assessmentId: string; gateId: string; stepId?: string; kind: 'practice' | 'assessment'; result: Result };

// Latest correction, else grade, for every graded assessment, in grading order.
export function effectiveScores(attempts: AttemptRecord[]): Scored[] {
  const rubrics = new Map<string, Rubric>();
  const results = new Map<string, Result>();
  for (const a of attempts) {
    if (a.type === 'rubric') rubrics.set(a.assessmentId, a);
    else if (a.type !== 'step') results.set(a.assessmentId, a.result);
  }
  const out: Scored[] = [];
  for (const [id, result] of results) {
    const r = rubrics.get(id);
    if (r) out.push({ assessmentId: id, gateId: r.gateId, stepId: r.stepId, kind: r.kind, result });
  }
  return out;
}

export function gateStatus(course: Course, p: Progress, attempts: AttemptRecord[]): Record<string, 'passed' | 'open'> {
  const scores = effectiveScores(attempts);
  const out: Record<string, 'passed' | 'open'> = {};
  for (const item of course.items) {
    if (!item.gated) continue;
    const passed = scores.some((s) => s.gateId === item.id && s.kind === 'assessment' && isPass(s.result, p.passMark));
    out[item.id] = passed ? 'passed' : 'open';
  }
  return out;
}

export type Stage = { name: 'learn' | 'exercise' | 'graded' | 'passed'; kind?: 'practice' | 'assessment'; score?: number; attempt: number };

// Where the learner is inside the current item, from the attempts alone (no AI involved).
export function stageOf(course: Course, p: Progress, attempts: AttemptRecord[]): Stage | null {
  const item = course.items.find((i) => i.id === p.position);
  if (!item) return null;
  const rubrics = attempts.filter((a): a is Rubric => a.type === 'rubric' && a.gateId === item.id);
  const attempt = rubrics.filter((r) => r.kind === 'assessment').length;
  const latest = rubrics.at(-1);
  if (item.gated && gateStatus(course, p, attempts)[item.id] === 'passed') return { name: 'passed', attempt };
  if (!latest) return { name: 'learn', attempt };
  const scored = effectiveScores(attempts).find((s) => s.assessmentId === latest.assessmentId);
  if (!scored) return { name: 'exercise', kind: latest.kind, attempt };
  // an ungated lesson has no gate to fail: once its exercise is graded it has been taught
  if (!item.gated) return { name: 'passed', attempt };
  return { name: 'graded', kind: latest.kind, score: scored.result.total, attempt };
}

function state(eid: string): { course: Course; p: Progress } {
  const p = getProgress(eid);
  if (!p) throw new Error(`no enrollment ${eid}`);
  return { course: loadCourse(p.courseId), p };
}

export function publishRubric(eid: string, a: { gateId: string; stepId?: string; kind: 'practice' | 'assessment'; scenario: string; items: RubricItem[] }): ToolResult {
  const { course } = state(eid);
  const item = course.items.find((i) => i.id === a.gateId);
  if (!item) return no(`unknown gate_id ${a.gateId}`);
  const bad = validateRubric(a.items, item.rubricSplit);
  if (bad) return no(bad);
  const n = readAttempts(eid).filter((r) => r.type === 'rubric' && r.gateId === a.gateId).length + 1;
  const assessmentId = `${a.gateId}-a${n}`;
  appendAttempt(eid, { type: 'rubric', assessmentId, gateId: a.gateId, stepId: a.stepId, kind: a.kind, scenario: a.scenario, items: a.items, at: new Date().toISOString() });
  return ok(`Rubric published as ${assessmentId}. Show it to the learner, then wait for the answer.`);
}

function gradeCommon(eid: string, assessmentId: string, items: GradeItems, critical: boolean) {
  const attempts = readAttempts(eid);
  const rubric = attempts.find((r): r is Rubric => r.type === 'rubric' && r.assessmentId === assessmentId);
  const result = rubric ? computeResult(rubric.items, items, critical) : `no rubric published for ${assessmentId}`;
  return { attempts, rubric, result };
}

function describe(eid: string, assessmentId: string, result: Result): string {
  const { passMark } = state(eid).p;
  const verdict = isPass(result, passMark) ? 'PASSED' : 'NOT PASSED';
  return `${assessmentId}: ${result.total}/100, pass mark ${passMark} → ${verdict}${result.critical ? ' (critical misconception)' : ''}`;
}

export function recordGrade(eid: string, a: { assessmentId: string; items: GradeItems; critical: boolean; feedback: string }): ToolResult {
  const { attempts, rubric, result } = gradeCommon(eid, a.assessmentId, a.items, a.critical);
  if (!rubric) return no(result as string);
  if (attempts.some((r) => r.type === 'grade' && r.assessmentId === a.assessmentId)) return no(`${a.assessmentId} is already graded; use correct_grade`);
  const lastLearner = readMessages(eid).filter((m) => m.role === 'learner').at(-1);
  if (!lastLearner || lastLearner.at < rubric.at) return no("wait for the learner's answer before grading");
  if (typeof result === 'string') return no(result);
  appendAttempt(eid, { type: 'grade', assessmentId: a.assessmentId, result, feedback: a.feedback, at: new Date().toISOString() });
  return ok(describe(eid, a.assessmentId, result));
}

// the app adds where and when: current position, enrollment, course
function addCorrection(eid: string, a: { concept: string; learnerSaid: string; correction: string; cause: Cause }, stepId?: string): void {
  const { course, p } = state(eid);
  appendCorrection(eid, { itemId: p.position, enrollmentId: eid, courseId: course.id, at: new Date().toISOString(), ...(stepId ? { stepId } : {}), ...a });
}

// threadId: set when the tutor runs inside a step's thread; the correction then belongs to that step
export function logCorrection(eid: string, a: { concept: string; learnerSaid: string; correction: string; cause: string }, threadId?: string): ToolResult {
  if (!CAUSES.includes(a.cause as Cause)) return no(`cause must be one of: ${CAUSES.join(', ')}`);
  addCorrection(eid, { ...a, cause: a.cause as Cause }, threadId ? getThread(eid, threadId)?.stepId : undefined);
  return ok('Logged.');
}

export function correctGrade(eid: string, a: { assessmentId: string; items: GradeItems; critical: boolean; reason: string }): ToolResult {
  const { attempts, rubric, result } = gradeCommon(eid, a.assessmentId, a.items, a.critical);
  if (!rubric) return no(result as string);
  if (!attempts.some((r) => r.type === 'grade' && r.assessmentId === a.assessmentId)) return no(`${a.assessmentId} has no grade to correct`);
  if (!a.reason.trim()) return no('a correction needs a reason');
  if (typeof result === 'string') return no(result);
  appendAttempt(eid, { type: 'correction', assessmentId: a.assessmentId, result, feedback: '', reason: a.reason, at: new Date().toISOString() });
  addCorrection(eid, { concept: 'grading', learnerSaid: `challenged grade ${a.assessmentId}`, correction: a.reason, cause: 'tutor-error' }, rubric.stepId);
  return ok(describe(eid, a.assessmentId, result));
}

// Grades a Week review drill. Practice only: it goes to drills.jsonl, so no grade, gate, certificate or position changes.
// The drill is the one the thread belongs to; its rubric was written with the drill.
export function recordDrillGrade(eid: string, a: { items: GradeItems; feedback: string }, threadId?: string): ToolResult {
  const t = threadId ? getThread(eid, threadId) : null;
  const review = t?.drillId ? readWeekReviews(eid)[t.itemId] : null;
  const drill = review && [...review.drills, ...(review.previous ?? [])].find((d) => d.id === t!.drillId);
  if (!t || !drill) return no('this is not a drill thread');
  if (readDrills(eid).some((g) => g.threadId === t.id)) return no('this drill answer is already graded');
  if (!readMessages(eid).some((m) => m.threadId === t.id && m.role === 'learner')) return no("wait for the learner's answer before grading");
  const result = computeResult(drill.rubric, a.items, false);
  if (typeof result === 'string') return no(result);
  appendDrill(eid, { type: 'drill', itemId: t.itemId, drillId: drill.id, threadId: t.id, total: result.total, items: result.items, feedback: a.feedback, at: new Date().toISOString() });
  return ok(`${drill.id}: ${result.total}/100 (practice only, no grade changes)`);
}

export function advance(eid: string, a: { to: string; recap: string }): ToolResult {
  const { course, p } = state(eid);
  if (!a.recap.trim()) return no('advance needs a recap: 2-3 short lines on what the learner showed and what stayed weak');
  const ids = course.items.map((i) => i.id);
  const cur = p.position === 'completed' ? ids.length : ids.indexOf(p.position);
  const target = a.to === 'completed' ? ids.length : ids.indexOf(a.to);
  if (target < 0) return no(`unknown lesson ${a.to}`);
  if (target >= cur + 2 || target === cur) {
    return no(target === cur ? `already at ${a.to}` : `cannot skip ahead; the next step is ${ids[cur + 1] ?? 'completed'}`);
  }
  if (target === cur + 1) {
    const gate = course.items[cur];
    if (gate.gated && gateStatus(course, p, readAttempts(eid))[gate.id] !== 'passed') {
      return no(`gate ${gate.id} not passed at pass mark ${p.passMark}`);
    }
  }
  const left = p.position;
  p.position = a.to;
  delete p.stepIndex;
  saveProgress(p);
  if (left !== 'completed') appendRecap(eid, { itemId: left, text: a.recap.trim(), at: new Date().toISOString() });
  return ok(`Position is now ${a.to}.`);
}

export function saveCheckpoint(eid: string, a: { summary: string; strengths: string; gaps: string; next: string }): ToolResult {
  const { course, p } = state(eid);
  const attempts = readAttempts(eid);
  const gates = gateStatus(course, p, attempts);
  const last = effectiveScores(attempts).slice(-3).map((s) => `${s.assessmentId} (${s.kind}): ${s.result.total}/100`);
  const md = [
    `# Checkpoint ${new Date().toISOString().slice(0, 10)} — ${course.title}`,
    `- Position: ${p.position}`,
    `- Pass mark: ${p.passMark}`,
    `- Gates: ${Object.entries(gates).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`,
    `- Last scores: ${last.join('; ') || 'none'}`,
    '', `## Summary`, a.summary, '', `## Strengths`, a.strengths, '', `## Gaps`, a.gaps, '', `## Next`, a.next, '',
  ].join('\n');
  writeCheckpoint(eid, md);
  return ok('Checkpoint saved.');
}

export function parkQuestion(eid: string, a: { question: string }): ToolResult {
  if (!a.question.trim()) return no('park_question needs the learner\'s question');
  appendParked(eid, { itemId: state(eid).p.position, text: a.question.trim(), at: new Date().toISOString() });
  return ok('Parked. Tell the learner in one line that it is on their Later list, then return to the step.');
}

export function noteLearner(eid: string, a: { text: string }): ToolResult {
  appendNote(eid, a.text);
  return ok('Noted.');
}

export function readCourse(eid: string, a: { path: string }): ToolResult {
  try {
    return ok(readCourseFile(state(eid).course, a.path));
  } catch (e) {
    return no((e as Error).message);
  }
}

