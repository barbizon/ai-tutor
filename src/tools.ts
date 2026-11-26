import { loadCourse, readCourseFile } from './courses.ts';
import type { Course } from './courses.ts';
import { computeResult, isPass, validateRubric } from './grading.ts';
import type { Deduction, Result, RubricItem } from './grading.ts';
import {
  appendAttempt, appendNote, getProgress, readAttempts, readMessages, saveProgress, writeCheckpoint,
} from './enrollment.ts';
import type { AttemptRecord, Progress } from './enrollment.ts';

export const TOOL_NAMES = [
  'publish_rubric', 'record_grade', 'correct_grade', 'advance', 'save_checkpoint', 'note_learner', 'read_course',
];

export type ToolResult = { ok: boolean; text: string };
type GradeItems = { name: string; deductions: Deduction[] }[];

const ok = (text: string): ToolResult => ({ ok: true, text });
const no = (text: string): ToolResult => ({ ok: false, text });

type Rubric = Extract<AttemptRecord, { type: 'rubric' }>;
type Scored = { assessmentId: string; gateId: string; kind: 'practice' | 'assessment'; result: Result };

// Latest correction, else grade, for every graded assessment, in grading order.
export function effectiveScores(attempts: AttemptRecord[]): Scored[] {
  const rubrics = new Map<string, Rubric>();
  const results = new Map<string, Result>();
  for (const a of attempts) {
    if (a.type === 'rubric') rubrics.set(a.assessmentId, a);
    else results.set(a.assessmentId, a.result);
  }
  const out: Scored[] = [];
  for (const [id, result] of results) {
    const r = rubrics.get(id);
    if (r) out.push({ assessmentId: id, gateId: r.gateId, kind: r.kind, result });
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

function state(courseId: string): { course: Course; p: Progress } {
  const p = getProgress(courseId);
  if (!p) throw new Error(`not enrolled in ${courseId}`);
  return { course: loadCourse(courseId), p };
}

export function publishRubric(courseId: string, a: { gateId: string; kind: 'practice' | 'assessment'; scenario: string; items: RubricItem[] }): ToolResult {
  const course = loadCourse(courseId);
  const item = course.items.find((i) => i.id === a.gateId);
  if (!item) return no(`unknown gate_id ${a.gateId}`);
  const bad = validateRubric(a.items, item.rubricSplit);
  if (bad) return no(bad);
  const n = readAttempts(courseId).filter((r) => r.type === 'rubric' && r.gateId === a.gateId).length + 1;
  const assessmentId = `${a.gateId}-a${n}`;
  appendAttempt(courseId, { type: 'rubric', assessmentId, gateId: a.gateId, kind: a.kind, scenario: a.scenario, items: a.items, at: new Date().toISOString() });
  return ok(`Rubric published as ${assessmentId}. Show it to the learner, then wait for the answer.`);
}

function gradeCommon(courseId: string, assessmentId: string, items: GradeItems, critical: boolean) {
  const attempts = readAttempts(courseId);
  const rubric = attempts.find((r): r is Rubric => r.type === 'rubric' && r.assessmentId === assessmentId);
  const result = rubric ? computeResult(rubric.items, items, critical) : `no rubric published for ${assessmentId}`;
  return { attempts, rubric, result };
}

function describe(courseId: string, assessmentId: string, result: Result): string {
  const { passMark } = state(courseId).p;
  const verdict = isPass(result, passMark) ? 'PASSED' : 'NOT PASSED';
  return `${assessmentId}: ${result.total}/100, pass mark ${passMark} → ${verdict}${result.critical ? ' (critical misconception)' : ''}`;
}

export function recordGrade(courseId: string, a: { assessmentId: string; items: GradeItems; critical: boolean; feedback: string }): ToolResult {
  const { attempts, rubric, result } = gradeCommon(courseId, a.assessmentId, a.items, a.critical);
  if (!rubric) return no(result as string);
  if (attempts.some((r) => r.type === 'grade' && r.assessmentId === a.assessmentId)) return no(`${a.assessmentId} is already graded; use correct_grade`);
  const lastLearner = readMessages(courseId).filter((m) => m.role === 'learner').at(-1);
  if (!lastLearner || lastLearner.at <= rubric.at) return no("wait for the learner's answer before grading");
  if (typeof result === 'string') return no(result);
  appendAttempt(courseId, { type: 'grade', assessmentId: a.assessmentId, result, feedback: a.feedback, at: new Date().toISOString() });
  return ok(describe(courseId, a.assessmentId, result));
}

export function correctGrade(courseId: string, a: { assessmentId: string; items: GradeItems; critical: boolean; reason: string }): ToolResult {
  const { attempts, rubric, result } = gradeCommon(courseId, a.assessmentId, a.items, a.critical);
  if (!rubric) return no(result as string);
  if (!attempts.some((r) => r.type === 'grade' && r.assessmentId === a.assessmentId)) return no(`${a.assessmentId} has no grade to correct`);
  if (!a.reason.trim()) return no('a correction needs a reason');
  if (typeof result === 'string') return no(result);
  appendAttempt(courseId, { type: 'correction', assessmentId: a.assessmentId, result, feedback: '', reason: a.reason, at: new Date().toISOString() });
  return ok(describe(courseId, a.assessmentId, result));
}

export function advance(courseId: string, a: { to: string }): ToolResult {
  const { course, p } = state(courseId);
  const ids = course.items.map((i) => i.id);
  const cur = p.position === 'completed' ? ids.length : ids.indexOf(p.position);
  const target = a.to === 'completed' ? ids.length : ids.indexOf(a.to);
  if (target < 0) return no(`unknown lesson ${a.to}`);
  if (target >= cur + 2 || target === cur) {
    return no(target === cur ? `already at ${a.to}` : `cannot skip ahead; the next step is ${ids[cur + 1] ?? 'completed'}`);
  }
  if (target === cur + 1) {
    const gate = course.items[cur];
    if (gate.gated && gateStatus(course, p, readAttempts(courseId))[gate.id] !== 'passed') {
      return no(`gate ${gate.id} not passed at pass mark ${p.passMark}`);
    }
  }
  p.position = a.to;
  saveProgress(p);
  return ok(`Position is now ${a.to}.`);
}

export function saveCheckpoint(courseId: string, a: { summary: string; strengths: string; gaps: string; next: string }): ToolResult {
  const { course, p } = state(courseId);
  const attempts = readAttempts(courseId);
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
  writeCheckpoint(courseId, md);
  return ok('Checkpoint saved.');
}

export function noteLearner(courseId: string, a: { text: string }): ToolResult {
  appendNote(courseId, a.text);
  return ok('Noted.');
}

export function readCourse(courseId: string, a: { path: string }): ToolResult {
  try {
    return ok(readCourseFile(loadCourse(courseId), a.path));
  } catch (e) {
    return no((e as Error).message);
  }
}

