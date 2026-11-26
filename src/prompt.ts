import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.ts';
import { readCourseFile } from './courses.ts';
import type { Course } from './courses.ts';
import { effectiveScores, gateStatus } from './tools.ts';
import { lastNotes, readAttempts, readCheckpoint, readMessages, readRecaps } from './enrollment.ts';
import type { AttemptRecord, Progress } from './enrollment.ts';

const MAX_NOTES = 15;

// full item list only for the module the learner is in; the others get one line
function outline(course: Course, p: Progress): string {
  const pos = course.items.findIndex((i) => i.id === p.position);
  const done = pos < 0 ? course.items.length : pos;      // items before the position are passed
  const currentModule = course.items[pos]?.moduleId;
  const lines = [`# Course outline: ${course.title} (style: ${course.style})`];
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

export function buildSystemPrompt(course: Course, p: Progress): string {
  const attempts = readAttempts(p.id);
  const gates = gateStatus(course, p, attempts);
  const scores = effectiveScores(attempts).slice(-3)
    .map((s) => `- ${s.assessmentId} (${s.kind}): ${s.result.total}/100${s.result.critical ? ' critical misconception' : ''}`);
  const passed = passedLessons(course, p);
  const current = course.items.find((i) => i.id === p.position);
  const notes = lastNotes(p.id, MAX_NOTES);
  const exercise = exerciseState(p, attempts);
  const checkpoint = readCheckpoint(p.id).trim();

  const parts = [
    fs.readFileSync(path.join(ROOT, 'platform', 'tutor-rules.md'), 'utf8').trim(),
    readCourseFile(course, 'tutor.md').trim(),
    outline(course, p),
    [
      '# Current state',
      `Today: ${new Date().toISOString().slice(0, 10)}`,
      `Position: ${p.position}`,
      `Pass mark: ${p.passMark} (current; no critical misconception allowed)`,
      `Gates: ${Object.entries(gates).map(([k, v]) => `${k} ${v}`).join(', ')}`,
      `Last scores:\n${scores.join('\n') || '- none yet'}`,
      ...(passed.length ? [`Passed lessons:\n${passed.join('\n')}`] : []),
      ...(exercise.length ? [`Current item, exercise state:\n${exercise.join('\n')}`] : []),
      `Learner notes (last ${MAX_NOTES}):\n${notes || '- none yet'}`,
      `Last checkpoint:\n${checkpoint || 'none'}`,
    ].join('\n'),
  ];
  if (current) parts.push(`# Current lesson file (${current.id})\n${readCourseFile(course, current.file).trim()}`);
  if (readMessages(p.id).length === 0 && fs.existsSync(path.join(course.dir, 'placement.md'))) {
    parts.push(`# Placement\n${readCourseFile(course, 'placement.md').trim()}`);
  }
  return parts.join('\n\n');
}

export function buildTurnMessage(eid: string, learnerText: string | null, p: Progress): string {
  const prefix = p.session && p.session.passMarkSeen !== p.passMark ? `[Pass mark changed to ${p.passMark}.] ` : '';
  return prefix + (learnerText ?? '[The learner opened the console. Greet briefly and start or resume.]');
}
