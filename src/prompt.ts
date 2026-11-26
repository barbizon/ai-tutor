import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.ts';
import { readCourseFile } from './courses.ts';
import type { Course } from './courses.ts';
import { effectiveScores, gateStatus } from './tools.ts';
import { readAttempts, readCheckpoint, readMessages, readNotes } from './enrollment.ts';
import type { Progress } from './enrollment.ts';

function outline(course: Course): string {
  const lines = [`# Course outline: ${course.title} (style: ${course.style})`];
  for (const m of course.modules) {
    lines.push(`Module ${m.id}: ${m.title}`);
    for (const i of course.items.filter((x) => x.moduleId === m.id)) {
      lines.push(`- ${i.id} (${i.kind}${i.gated ? ', gated' : ''}): ${i.title}`);
    }
  }
  return lines.join('\n');
}

export function buildSystemPrompt(course: Course, p: Progress): string {
  const attempts = readAttempts(p.courseId);
  const gates = gateStatus(course, p, attempts);
  const scores = effectiveScores(attempts).slice(-3)
    .map((s) => `- ${s.assessmentId} (${s.kind}): ${s.result.total}/100${s.result.critical ? ' critical misconception' : ''}`);
  const current = course.items.find((i) => i.id === p.position);
  const notes = readNotes(p.courseId).trim();
  const checkpoint = readCheckpoint(p.courseId).trim();

  const parts = [
    fs.readFileSync(path.join(ROOT, 'platform', 'tutor-rules.md'), 'utf8').trim(),
    readCourseFile(course, 'tutor.md').trim(),
    outline(course),
    [
      '# Current state',
      `Today: ${new Date().toISOString().slice(0, 10)}`,
      `Position: ${p.position}`,
      `Pass mark: ${p.passMark} (current; no critical misconception allowed)`,
      `Gates: ${Object.entries(gates).map(([k, v]) => `${k} ${v}`).join(', ')}`,
      `Last scores:\n${scores.join('\n') || '- none yet'}`,
      `Learner notes:\n${notes || '- none yet'}`,
      `Last checkpoint:\n${checkpoint || 'none'}`,
    ].join('\n'),
  ];
  if (current) parts.push(`# Current lesson file (${current.id})\n${readCourseFile(course, current.file).trim()}`);
  if (readMessages(p.courseId).length === 0 && fs.existsSync(path.join(course.dir, 'placement.md'))) {
    parts.push(`# Placement\n${readCourseFile(course, 'placement.md').trim()}`);
  }
  return parts.join('\n\n');
}

export function buildTurnMessage(courseId: string, learnerText: string | null, p: Progress): string {
  const prefix = p.session && p.session.passMarkSeen !== p.passMark ? `[Pass mark changed to ${p.passMark}.] ` : '';
  return prefix + (learnerText ?? '[The learner opened the console. Greet briefly and start or resume.]');
}
