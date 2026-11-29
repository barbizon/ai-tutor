import { listCourses } from './courses.ts';
import type { Course } from './courses.ts';
import { listEnrollments, runsOf, readAttempts, readCheckpoint, readMessages } from './enrollment.ts';
import type { AttemptRecord, Progress } from './enrollment.ts';
import { isPass } from './grading.ts';
import { loadSteps, stepLabel } from './steps.ts';
import { reviewCount } from './review.ts';
import { taskGrades } from './player.ts';
import { effectiveScores, gateStatus, stageOf } from './tools.ts';

type Status = 'passed' | 'retest' | 'in-progress' | 'not-started';

const stripMarkdown = (s: string) => s
  .replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
  .replace(/[*_~]+/g, '').replace(/\s+/g, ' ').trim();

// the tutor's trailing "[[choices: ...]]" line is UI-only
export const stripChoices = (s: string) => s.replace(/\s*\[\[[\s\S]*$/, '');

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n).trimEnd() + '…' : s);

// the "## Next" section of the latest checkpoint
function checkpointNext(eid: string): string {
  const m = readCheckpoint(eid).match(/^## Next\n([\s\S]*?)(?=\n## |$)/m);
  return m ? stripMarkdown(m[1]) : '';
}

function stoppedAt(eid: string): string {
  const next = checkpointNext(eid);
  if (next) return next;
  const last = readMessages(eid).filter((m) => m.role === 'tutor').at(-1);
  return last ? clip(stripMarkdown(stripChoices(last.text)), 160) : '';
}

// steps mode: the current step's title or question
function stepsStoppedAt(course: Course, p: Progress): string | null {
  const item = course.items.find((i) => i.id === p.position);
  const steps = item && loadSteps(course, item);
  return steps?.length ? stepLabel(steps[Math.min(p.stepIndex ?? 0, steps.length - 1)]) : null;
}

function gradeRows(course: Course, p: Progress, attempts: AttemptRecord[]) {
  const scores = effectiveScores(attempts);
  const gates = gateStatus(course, p, attempts);
  const rows = [];
  let notStartedCount = 0;
  for (const item of course.items) {
    const rubrics = attempts.filter((a) => a.type === 'rubric' && a.gateId === item.id && a.kind === 'assessment');
    const hasRubric = attempts.some((a) => a.type === 'rubric' && a.gateId === item.id);
    const current = item.id === p.position;
    if (!hasRubric && !current) {
      if (item.gated) notStartedCount++;
      continue;
    }
    const graded = scores.filter((s) => s.gateId === item.id && s.kind === 'assessment');
    const last = graded.at(-1);
    const latest = last && {
      total: last.result.total,
      items: last.result.items.map((i) => ({ name: i.name, earned: i.earned, max: i.max })),
      critical: last.result.critical,
      passed: isPass(last.result, p.passMark),
    };
    let status: Status = 'in-progress';
    if (gates[item.id] === 'passed') status = 'passed';
    else if (latest) status = 'retest';
    else if (!hasRubric) status = 'not-started';
    rows.push({
      itemId: item.id, title: item.title, attempts: rubrics.length, latest,
      best: graded.length ? Math.max(...graded.map((s) => s.result.total)) : null, status,
    });
  }
  return { rows, notStartedCount };
}

// a run of a course deleted forever: what is left of it, without the course
function removedRun(p: Progress) {
  const latest = new Map<string, number>();
  for (const s of effectiveScores(readAttempts(p.id))) if (s.kind === 'assessment') latest.set(s.gateId, s.result.total);
  return { id: p.id, ...p.courseRemoved!, startedAt: p.startedAt, lastActivityAt: p.lastActivityAt, grades: [...latest.values()] };
}

export function dashboardJson(userId: string) {
  const courses = [];
  const removed = [];
  const catalog = listCourses();
  for (const p of listEnrollments().filter((r) => r.userId === userId)) {
    const c = catalog.find((x) => x.id === p.courseId);
    if (p.binnedAt) continue;
    if (!c) { if (p.courseRemoved) removed.push(removedRun(p)); continue; }
    const runs = runsOf(c.id, userId);
    const attempts = readAttempts(p.id);
    const gates = gateStatus(c, p, attempts);
    const gated = Object.keys(gates).length;
    const passed = Object.values(gates).filter((g) => g === 'passed').length;
    const item = c.items.find((i) => i.id === p.position);
    const { rows, notStartedCount } = gradeRows(c, p, attempts);
    courses.push({
      id: p.id, courseId: c.id, runNumber: runs.findIndex((r) => r.id === p.id) + 1, runCount: runs.length, title: c.title, category: c.category, icon: c.icon, color: c.color, startedAt: p.startedAt, passMark: p.passMark, engine: p.engine, model: p.model,
      passed, gated, percent: gated ? Math.round((passed / gated) * 100) : 0, lastActivityAt: p.lastActivityAt,
      position: { id: p.position, title: item?.title ?? null, moduleTitle: c.modules.find((m) => m.id === item?.moduleId)?.title ?? null },
      stage: stageOf(c, p, attempts),
      stoppedAt: stepsStoppedAt(c, p) ?? stoppedAt(p.id),
      grades: rows, tasks: taskGrades(p.id), notStartedCount, reviewCount: reviewCount(p.id), completed: p.position === 'completed',
    });
  }
  const latestTotals = courses.flatMap((c) => c.grades.flatMap((g) => (g.latest ? [g.latest.total] : [])));
  return {
    summary: {
      coursesInProgress: courses.filter((c) => c.position.id !== 'completed').length,
      gatesPassed: courses.reduce((a, c) => a + c.passed, 0),
      gatesTotal: courses.reduce((a, c) => a + c.gated, 0),
      averageScore: latestTotals.length ? Math.round(latestTotals.reduce((a, b) => a + b, 0) / latestTotals.length) : null,
      lastActivityAt: courses.map((c) => c.lastActivityAt).sort().at(-1) ?? null,
    },
    courses,
    removed,
  };
}
