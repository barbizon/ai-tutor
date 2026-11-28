import { listCourses } from './courses.ts';
import { readActivity, readRecaps } from './enrollment.ts';
import { readPeriods } from './study-time.ts';
import { dashboardJson } from './dashboard.ts';
import { getUser } from './users.ts';
import { adminsOf } from './business.ts';
import { teamCredits, usedThisMonth } from './credits.ts';
import { creditsByUser } from './spend.ts';
import type { Business } from './business.ts';

const WEEK_MS = 7 * 86400_000;
const mean = (xs: number[]) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;

type Dash = ReturnType<typeof dashboardJson>;

const seconds = (eids: string[]) => Math.round(eids.reduce((a, eid) => a + (readActivity(eid)?.total ?? 0), 0));

// a member's standing in one assigned course, from their latest live run of it
function courseStatus(d: Dash, courseId: string) {
  const run = d.courses.filter((c) => c.courseId === courseId).at(-1);
  if (!run) return { courseId, status: 'not-started' as const, percent: 0 };
  return { courseId, status: run.position.id === 'completed' ? 'completed' as const : 'in-progress' as const, percent: run.percent };
}

function memberBase(b: Business, userId: string) {
  const u = getUser(userId)!;
  return { userId, name: u.name, email: u.email, role: adminsOf(b).includes(userId) ? 'admin' as const : 'member' as const,
    perms: { teamLearner: !!u.perms.teamLearner, teamAuthor: !!u.perms.teamAuthor, teamAdmin: !!u.perms.teamAdmin }, joinedAt: b.joined[userId] ?? u.createdAt };
}

function memberStats(b: Business, userId: string, used: Record<string, number>) {
  const d = dashboardJson(userId);
  const s = d.summary;
  const spent = creditsByUser(userId);
  const latest = [...d.courses].sort((x, y) => x.lastActivityAt.localeCompare(y.lastActivityAt)).at(-1);
  return {
    ...memberBase(b, userId),
    runs: d.courses.length,
    creditsUsed: used[userId] ?? 0,
    coursesInProgress: s.coursesInProgress,
    coursesCompleted: d.courses.length - s.coursesInProgress,
    progress: s.gatesTotal ? Math.round((s.gatesPassed / s.gatesTotal) * 100) : 0,
    currentCourse: latest?.title ?? null,
    currentLesson: latest ? latest.position.title ?? 'Completed' : null,
    // every course the member has started (latest run of each), most recent first
    courses: [...d.courses].sort((x, y) => y.lastActivityAt.localeCompare(x.lastActivityAt))
      .filter((c, i, all) => all.findIndex((o) => o.courseId === c.courseId) === i)       // a restarted course: its latest run only
      .map((c) => {
        const totals = c.grades.flatMap((g) => (g.latest ? [g.latest.total] : []));
        return { title: c.title, credits: spent[c.courseId] ?? 0, icon: c.icon, lesson: c.position.id === 'completed' ? 'Completed' : c.position.title ?? '', percent: c.percent,
          averageGrade: totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : null,
          timeOnScreen: seconds([c.id]), lastActive: c.lastActivityAt };
      }),
    averageGrade: s.averageScore,
    timeOnScreen: seconds(d.courses.map((c) => c.id)),
    lastActive: s.lastActivityAt,
    assigned: b.assigned.map((id) => courseStatus(d, id)),
  };
}

export function assignedJson(b: Business) {
  const catalog = listCourses();
  return b.assigned.flatMap((id) => {
    const c = catalog.find((x) => x.id === id);
    return c ? [{ courseId: id, title: c.title }] : [];
  });
}

export function teamJson(b: Business) {
  const used = usedThisMonth();
  const members = b.members.map((id) => memberStats(b, id, used));
  const week = Date.now() - WEEK_MS;
  return {
    assigned: assignedJson(b),
    credits: teamCredits(b.id),
    summary: {
      members: members.length,
      activeThisWeek: members.filter((m) => m.lastActive && new Date(m.lastActive).getTime() >= week).length,
      averageProgress: mean(members.filter((m) => m.runs > 0).map((m) => m.progress)),
      averageGrade: mean(members.flatMap((m) => m.averageGrade === null ? [] : [m.averageGrade])),
    },
    members,
  };
}

// read-only: the member's live runs with what they passed, their recaps and time
export function memberJson(b: Business, userId: string) {
  const d = dashboardJson(userId);
  const catalog = listCourses();
  return {
    member: memberBase(b, userId),
    runs: d.courses.map((r) => {
      const items = catalog.find((c) => c.id === r.courseId)?.items ?? [];
      return {
        id: r.id, courseId: r.courseId, title: r.title, icon: r.icon, color: r.color, runNumber: r.runNumber, runCount: r.runCount,
        startedAt: r.startedAt, percent: r.percent, passed: r.passed, gated: r.gated, passMark: r.passMark,
        completed: r.position.id === 'completed', position: r.position,
        gates: r.grades.filter((g) => g.status === 'passed').map((g) => ({ itemId: g.itemId, title: g.title, score: g.best })),
        recaps: readRecaps(r.id).map((x) => ({ itemId: x.itemId, title: items.find((i) => i.id === x.itemId)?.title ?? x.itemId, text: x.text, at: x.at })),
        timeOnScreen: seconds([r.id]), lastActive: r.lastActivityAt,
      };
    }),
    // every study period of the live runs, newest first
    studyTime: { periods: d.courses.flatMap((r) => readPeriods(r.id).map((p) => ({ ...p, courseId: r.courseId, title: r.title, icon: r.icon })))
      .sort((a, b) => b.start.localeCompare(a.start)) },
  };
}
