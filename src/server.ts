import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, coursesDir, dataDir } from './paths.ts';
import { listCourses, loadCourse, readCourseFile } from './courses.ts';
import type { Course } from './courses.ts';
import {
  backfillAllMessages, backfillMessages, createEnrollment, deleteEnrollment, getProgress, listThreads, readAttempts, readMessages, readRecaps, readActivity, recordBeat, runNumber, runsOf, saveProgress,
} from './enrollment.ts';
import type { AttemptRecord, Progress } from './enrollment.ts';
import { effectiveScores, gateStatus, stageOf } from './tools.ts';
import { abortRun, isBusy, runTurn, stopTurn } from './session.ts';
import { draftFiles, draftRoot, getBuild, listBuilds, readBuildMessages, readLastFix, recoverBuilds, saveBuild, unitsFor, createBuild, buildDir } from './builds.ts';
import type { Build } from './builds.ts';
import { MAX_MATERIAL_BYTES, addMaterial } from './materials.ts';
import { fixAll, interviewTurn, publishBuild, startFillSteps, startRevise, startTranslate, startGeneration, stopBuild } from './builder.ts';
import { readFile } from './builder-tools.ts';
import { stepsFile } from './steps.ts';
import { validateCourse } from './validate.ts';
import { syllabusJson } from './syllabus.ts';
import { playerCtx } from './player.ts';
import { deleteCheck, deleteForever } from './delete-forever.ts';
import { isPass } from './grading.ts';
import { dashboardJson } from './dashboard.ts';
import { courseInsights } from './insights.ts';
import { ensureEstimates, estimateFields } from './estimates.ts';
import { creditsByCourse, creditsPerRunByCourse } from './spend.ts';
import { readPeriods } from './study-time.ts';import { addComment, ratingOf, setRating } from './feedback.ts';
import { COOKIE, PERMS, archivedCourses, courseLanguageOf, setCourseLanguage, courseOwners, courseTeams, deleteUser, ensureAdmin, getUser, listUsers, normalizeEmail, removeCourseOwner, renameUser, setCourseTeam, setLimits, setPerms, setArchived, setBlocked, setCourseOwner, signIn, userFromCookie } from './users.ts';
import { businessByCode, businessOf, createBusiness, deleteBusiness, formatCode, getBusiness, renameBusiness, joinBusiness, leaveBusiness, removeMember, resetCode, setAssigned, setMemberPerms, setTeamLanguage, teamLanguage } from './business.ts';
import { isLanguage } from './languages.ts';
import { translationGroup, translationsOf } from './translations.ts';
import { canApprove, canAuthor, canManage, canOpen, effectivePerms, isTeamAdmin, newCourseTeam, resubmitCourse, submitCourse, visibility } from './access.ts';
import { approvals, clearApproval, markRejected, pendingJson } from './approvals.ts';
import { AVERAGES, LIST_RATES, MODELS, RATE_KINDS, getSettings, planPrice, saveSettings } from './settings.ts';
import type { Plan, Rates, Settings as AdminSettings } from './settings.ts';
import { certificateJson } from './certificate.ts';
import { courseIdOf, exportCourse, installCourse } from './course-file.ts';
import { exportProgress, importProgress, progressFileName } from './progress-file.ts';
import { answerReview, reviewCount, reviewItems } from './review.ts';
import { availableModels, readScan, scan } from './scan.ts';
import type { Scan } from './scan.ts';
import { creditsJson, declineMemberRequest, estimatesFor, gift, memberRequestsJson, requestCustom, startPlan, handleRequest, needCredits, requestPlan, requestsJson } from './credits.ts';
import { assignedJson, memberJson, teamJson } from './team.ts';
import { checkCourseLimit, checkCreateLimit } from './limits.ts';
import { companiesJson, companyJson, usersJson } from './admin.ts';
import type { User } from './users.ts';
import * as player from './player.ts';
import type { Run } from './player.ts';
import { drillAnswer, weekAvailable, weekView, writeWeek } from './week.ts';

const STATIC: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/util.js': ['util.js', 'text/javascript; charset=utf-8'],
  '/courses-view.js': ['courses-view.js', 'text/javascript; charset=utf-8'],
  '/course-view.js': ['course-view.js', 'text/javascript; charset=utf-8'],
  '/team-view.js': ['team-view.js', 'text/javascript; charset=utf-8'],
  '/admin-view.js': ['admin-view.js', 'text/javascript; charset=utf-8'],
  '/insights-view.js': ['insights-view.js', 'text/javascript; charset=utf-8'],
  '/console-view.js': ['console-view.js', 'text/javascript; charset=utf-8'],
  '/builder-view.js': ['builder-view.js', 'text/javascript; charset=utf-8'],
  '/player-view.js': ['player-view.js', 'text/javascript; charset=utf-8'],
  '/review-view.js': ['review-view.js', 'text/javascript; charset=utf-8'],
  '/task-view.js': ['task-view.js', 'text/javascript; charset=utf-8'],
  '/week-view.js': ['week-view.js', 'text/javascript; charset=utf-8'],
  '/certificate-view.js': ['certificate-view.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
};

// the logo, icons and mascot under public/brand/
const BRAND_TYPES: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<any> {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'invalid JSON'); }
}

// a raw request body (an uploaded file), refused above `max` bytes
async function readBytes(req: http.IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new HttpError(413, 'Each file can be at most 10 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

type Settings = { passMark?: unknown };

function validate(s: Settings): { passMark?: number } {
  const out: { passMark?: number } = {};
  if (s.passMark !== undefined) {
    if (!Number.isInteger(s.passMark) || (s.passMark as number) < 1 || (s.passMark as number) > 100) throw new HttpError(400, 'passMark must be an integer 1-100');
    out.passMark = s.passMark as number;
  }
  return out;
}

// a course the user cannot see is a missing course; one they see but may not manage is 403
function requireOwner(courseId: string, user: User): void {
  if (!canOpen(user, courseId)) throw new HttpError(404, 'course not found');
  if (!canManage(user, courseId)) throw new HttpError(403, 'not-owner');
}

// the Course builder and Upload course are for Team Authors and Admins
function requireAuthor(user: User): void {
  if (!canAuthor(user)) throw new HttpError(403, 'not-author');
}

// 409 course-limit / 403 create-limit with the limit, so the page can say it in words
function refuse(res: http.ServerResponse, e: { status: number; error: string; limit: number }): void {
  send(res, e.status, { error: e.error, limit: e.limit });
}

function courseOr404(id: string) {
  try { return loadCourse(id); } catch { throw new HttpError(404, 'course not found'); }
}

// a course the user can see or already has a run of
function openCourseOr404(id: string, user: User) {
  const course = courseOr404(id);
  if (!canOpen(user, id)) throw new HttpError(404, 'course not found');
  return course;
}

// a run that is not the current user's does not exist for them
function enrollmentOr404(eid: string, user: User): Progress {
  const p = getProgress(eid);
  if (!p || p.userId !== user.id) throw new HttpError(404, 'enrollment not found');
  backfillMessages(eid);
  return p;
}

function runJson(c: Course, p: Progress) {
  const gates = gateStatus(c, p, readAttempts(p.id));
  const passedGates = Object.values(gates).filter((g) => g === 'passed').length;
  const gatedCount = Object.keys(gates).length;
  const item = c.items.find((i) => i.id === p.position);
  return {
    id: p.id, runNumber: runNumber(p), startedAt: p.startedAt, binnedAt: p.binnedAt ?? null,
    percent: gatedCount ? Math.round((passedGates / gatedCount) * 100) : 0,
    positionTitle: item?.title ?? null, moduleNumber: c.modules.findIndex((m) => m.id === item?.moduleId) + 1,
    passedGates, gatedCount,
  };
}

function ownerJson(userId: string | undefined) {
  const u = getUser(userId);
  return u ? { name: u.name } : null;
}

function listJson(user: User) {
  const owners = courseOwners();
  const archived = archivedCourses();
  const visible = visibility(user);
  const teams = courseTeams();
  const waiting = approvals();
  const perRun = creditsPerRunByCourse();
  const all = listCourses();
  // hidden courses and archived ones stay for those who can edit them and for those with a run; the catalog screen hides them from the rest
  return all.filter((c) => (visible(c.id) || runsOf(c.id, user.id).length) && (!archived[c.id] || canManage(user, c.id) || runsOf(c.id, user.id).length)).map((c) => ({
    archived: !!archived[c.id], visible: visible(c.id), team: teams[c.id] ? { id: teams[c.id], name: getBusiness(teams[c.id])?.name ?? '' } : null,
    owner: ownerJson(owners[c.id]), mine: owners[c.id] === user.id, canEdit: canManage(user, c.id),
    ...(waiting[c.id] ? { approval: { status: waiting[c.id].status, ...(waiting[c.id].reason ? { reason: waiting[c.id].reason } : {}) }, canApprove: canApprove(user, c.id) } : {}),
    id: c.id, title: c.title, description: c.description, audience: c.audience, category: c.category, language: c.language, defaultPassMark: c.defaultPassMark, itemCount: c.items.length,
    style: c.style, icon: c.icon, color: c.color, ...estimateFields(c.id, perRun),
    missingSteps: c.items.filter((i) => i.kind === 'lesson' && !fs.existsSync(stepsFile(c, i))).length,
    runs: runsOf(c.id, user.id).map((p) => runJson(c, p)),
    rating: ratingOf(c.id, user.id),
    translations: translationsOf(all, c, (t) => visible(t.id) && !archived[t.id]),
  }));
}

// assessment ids are built as `<gateId>-a<N>` (see publishRubric)
function attemptNumber(assessmentId: string): number {
  return Number(assessmentId.slice(assessmentId.lastIndexOf('-a') + 2));
}

function detailJson(eid: string, user: User) {
  const p = enrollmentOr404(eid, user);
  const course = courseOr404(p.courseId);
  const attempts = readAttempts(eid);
  const messages = readMessages(eid);
  return {
    course: {
      id: course.id, title: course.title, icon: course.icon, color: course.color, modules: course.modules,
      rating: ratingOf(course.id, user.id),
      items: course.items.map((i) => ({ id: i.id, title: i.title, kind: i.kind, gated: i.gated, moduleId: i.moduleId })),
    },
    enrollment: { ...p, runNumber: runNumber(p) },
    gates: gateStatus(course, p, attempts),
    scores: effectiveScores(attempts).map((s) => ({
      assessmentId: s.assessmentId, gateId: s.gateId, attempt: attemptNumber(s.assessmentId), kind: s.kind, total: s.result.total,
      critical: s.result.critical, passed: isPass(s.result, p.passMark),
    })),
    stage: stageOf(course, p, attempts),
    reviewCount: reviewCount(eid),
    messages: messages.filter((m) => m.itemId === p.position),
  };
}

// bold term names of the lesson's "## Key terms" section
function keyTerms(course: Course, item: Course['items'][number]): string[] {
  const text = readCourseFile(course, item.file);
  const start = text.search(/^## Key terms/m);
  if (start < 0) return [];
  const section = text.slice(start).split('\n').slice(1);
  const end = section.findIndex((l) => l.startsWith('## '));
  const body = (end < 0 ? section : section.slice(0, end)).join('\n');
  return [...body.matchAll(/^- \*\*(.+?)\*\*/gm)].map((m) => m[1]);
}

// what happened in one lesson
function itemJson(eid: string, itemId: string, user: User) {
  const p = enrollmentOr404(eid, user);
  const course = courseOr404(p.courseId);
  const messages = readMessages(eid);
  const item = course.items.find((i) => i.id === itemId);
  if (!item) throw new HttpError(404, 'item not found');
  const hidden = new Set(listThreads(eid).filter((t) => t.mode === 'week' || t.mode === 'drill').map((t) => t.id));
  const attempts = readAttempts(eid);
  const corrections = attempts.filter((a): a is Extract<AttemptRecord, { type: 'grade' | 'correction' }> => a.type === 'correction');
  const grades = effectiveScores(attempts).filter((s) => s.gateId === item.id).map((s) => ({
    assessmentId: s.assessmentId, attempt: attemptNumber(s.assessmentId), kind: s.kind, total: s.result.total,
    critical: s.result.critical, passed: isPass(s.result, p.passMark),
    items: s.result.items.map((i) => ({ name: i.name, earned: i.earned, max: i.max, deductions: i.deductions })),
    correctionReason: corrections.findLast((a) => a.assessmentId === s.assessmentId)?.reason ?? null,
  }));
  return {
    item: { id: item.id, title: item.title, kind: item.kind },
    recap: readRecaps(eid).find((r) => r.itemId === item.id)?.text ?? null,
    keyTerms: keyTerms(course, item), grades, weekReview: weekAvailable(eid, item.id),
    // the Week review's AI conversations (the JSON it wrote, the drill answers) belong to that page, not to the lesson record
    messages: messages.filter((m) => m.itemId === item.id && !hidden.has(m.threadId ?? '')),
  };
}

// streams one turn as server-sent events; the learner leaving stops it instead of letting it finish unseen
async function stream(res: http.ServerResponse, eid: string, work: Run, leave: () => Promise<void> = () => stopTurn(eid)): Promise<void> {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  res.on('close', () => { if (!res.writableFinished) void leave(); });
  const write = (e: unknown) => { if (!res.destroyed) res.write(`data: ${JSON.stringify(e)}\n\n`); };
  try {
    await work(write);
  } catch (e) {
    write({ type: 'error', message: (e as Error).message });
  }
  write({ type: 'done' });
  res.end();
}

// the routes under /api/enrollments/:eid/player
async function handlePlayer(req: http.IncomingMessage, res: http.ServerResponse, eid: string, parts: string[]): Promise<void> {
  const [, , , , sub, tid] = parts;
  if (req.method === 'GET' && parts.length === 4) return send(res, 200, player.playerState(eid));
  if (req.method !== 'POST') throw new HttpError(404, 'not found');
  const body = await readJson(req);
  if (sub === 'next') return send(res, 200, player.next(eid));
  if (sub === 'known') return send(res, 200, player.known(eid, body.term));
  if (sub === 'skip') return send(res, 200, player.skipGate(eid));
  if (sub === 'task') return send(res, 200, player.raiseView(eid, body.itemId, body.stepId));
  // everything below runs the AI, one turn at a time per enrollment
  let started: { run: Run } | { checked: unknown };
  if (sub === 'answer') started = player.answer(eid, body.answer);
  else if (sub === 'raise') started = player.raiseAnswer(eid, body.itemId, body.stepId, body.answer);
  else if (sub === 'variant') started = player.newVariant(eid);
  else if (sub === 'thread' && !tid) started = player.startThread(eid, body.stepId, body.mode, body.message);
  else if (sub === 'thread') started = player.continueThread(eid, tid, body.message);
  else throw new HttpError(404, 'not found');
  if ('checked' in started) return send(res, 200, started.checked);
  return stream(res, eid, started.run);
}

// the routes under /api/enrollments/:eid/week/:itemId
async function handleWeek(req: http.IncomingMessage, res: http.ServerResponse, eid: string, parts: string[]): Promise<void> {
  const [, , , , rawItem, sub, drillId, last] = parts;
  const itemId = decodeURIComponent(rawItem ?? '');
  if (req.method === 'GET' && parts.length === 5) return send(res, 200, weekView(eid, itemId));
  if (req.method !== 'POST') throw new HttpError(404, 'not found');
  if (sub === 'write' && parts.length === 6) return stream(res, eid, writeWeek(eid, itemId).run);
  if (sub === 'drill' && last === 'answer' && parts.length === 8) return stream(res, eid, drillAnswer(eid, itemId, drillId, (await readJson(req)).answer).run);
  throw new HttpError(404, 'not found');
}

function buildOr404(bid: string, user: User): Build {
  const b = getBuild(bid);
  if (!b || b.userId !== user.id) throw new HttpError(404, 'build not found');
  return b;
}

const progressOf = (b: Build) => ({ done: b.units.filter((u) => u.status === 'done').length, total: b.units.length });

// revise builds: the draft files that differ from the live course, with both texts for the diff
function changedFiles(b: Build) {
  const live = path.join(coursesDir(), b.courseId);
  return draftFiles(b.id).flatMap((f) => {
    const after = fs.readFileSync(path.join(draftRoot(b.id), b.courseId, f), 'utf8');
    const p = path.join(live, f);
    const before = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
    return before === after ? [] : [{ path: f, before, after }];
  });
}

function buildDetailJson(b: Build) {
  const files = draftFiles(b.id);
  const checked = files.includes('course.yaml') && (b.phase === 'review' || b.phase === 'stopped');
  return { build: b, messages: readBuildMessages(b.id), files, validation: checked ? validateCourse(b.courseId, draftRoot(b.id)) : null,
    lastFix: readLastFix(b.id),
    changes: b.kind === 'revise' && (b.phase === 'review' || b.phase === 'stopped') ? changedFiles(b) : [] };
}

async function handleBuilds(req: http.IncomingMessage, res: http.ServerResponse, url: URL, parts: string[], user: User): Promise<void> {
  requireAuthor(user);
  const [, , bid, action] = parts;
  if (req.method === 'GET' && parts.length === 2) return send(res, 200, listBuilds().filter((b) => b.userId === user.id).map((b) => ({ ...b, progress: progressOf(b) })));
  if (req.method === 'POST' && parts.length === 2) {
    const over = checkCreateLimit(user);
    if (over) return refuse(res, over);
    needCredits(user.id);
    const { title, description, category, language, withMaterials, followExactly } = await readJson(req);
    // with files the description is optional: they say what the course is about
    const needed = withMaterials ? [title, category] : [title, description, category];
    for (const v of needed) if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, withMaterials ? 'Enter a title and a category.' : 'Enter a title, a description and a category.');
    if (withMaterials && description !== undefined && typeof description !== 'string') throw new HttpError(400, 'The description must be text.');
    if (category.trim().length > 60) throw new HttpError(400, 'The category can be at most 60 characters.');
    if (language !== undefined && !isLanguage(language)) throw new HttpError(400, 'Choose a course language.');
    return send(res, 200, createBuild({ kind: 'new', title: title.trim(), description: (description ?? '').trim(), category: category.trim(), language: language ?? courseLanguageOf(user), model: getSettings().builderModel, userId: user.id,
      ...(withMaterials ? { materialsMode: followExactly ? 'exact' as const : 'guide' as const } : {}) }));
  }
  if (req.method === 'POST' && bid === 'fill-steps' && parts.length === 3) {
    const { courseId } = await readJson(req);
    const course = courseOr404(courseId);
    requireOwner(course.id, user);
    needCredits(user.id);
    if (!course.items.some((i) => i.kind === 'lesson' && !fs.existsSync(stepsFile(course, i)))) throw new HttpError(400, 'Every lesson already has written steps.');
    return send(res, 200, startFillSteps(course.id, getSettings().builderModel, user.id));
  }
  if (req.method === 'POST' && bid === 'revise' && parts.length === 3) {
    const { courseId, itemId } = await readJson(req);
    const course = courseOr404(courseId);
    requireOwner(course.id, user);
    needCredits(user.id);
    if (!course.items.some((i) => i.id === itemId && i.kind === 'lesson')) throw new HttpError(404, 'lesson not found');
    return send(res, 200, startRevise(course.id, itemId, getSettings().builderModel, user.id));
  }
  if (req.method === 'POST' && bid === 'translate' && parts.length === 3) {
    const { courseId, language } = await readJson(req);
    const course = courseOr404(courseId);
    requireOwner(course.id, user);
    if (!isLanguage(language)) throw new HttpError(400, 'Choose a language.');
    // one course per language in a group; the course's own language is in it
    const all = listCourses();
    if ([course, ...translationGroup(all, course)].some((c) => c.language === language)) throw new HttpError(400, 'This course already exists in that language.');
    const id = `${course.id}-${language}`;
    if (all.some((c) => c.id === id) || listBuilds().some((x) => x.courseId === id && x.phase !== 'published')) throw new HttpError(409, 'A translation into that language is already being made.');
    const over = checkCreateLimit(user);          // a translation is a new course
    if (over) return refuse(res, over);
    needCredits(user.id);
    return send(res, 200, startTranslate(course, language, getSettings().builderModel, user.id));
  }
  if (!bid) throw new HttpError(404, 'not found');
  const b = buildOr404(bid, user);
  if (req.method === 'GET' && parts.length === 3) return send(res, 200, buildDetailJson(b));
  if (req.method === 'GET' && action === 'file') {
    const r = readFile(bid, { path: url.searchParams.get('path') ?? '' });
    if (!r.ok) throw new HttpError(400, r.text);
    return send(res, 200, { path: url.searchParams.get('path'), text: r.text });
  }
  if (req.method === 'DELETE' && action === 'comments' && parts.length === 5) {
    if (b.phase !== 'review') return send(res, 409, { error: 'phase' });
    const i = Number(parts[4]);
    if (!Number.isInteger(i) || i < 0 || i >= (b.comments ?? []).length) throw new HttpError(404, 'comment not found');
    b.comments!.splice(i, 1);
    saveBuild(b);
    return send(res, 200, b);
  }
  if (req.method === 'DELETE' && parts.length === 3) {
    await stopBuild(bid);
    fs.rmSync(buildDir(bid), { recursive: true, force: true });
    return send(res, 200, { ok: true });
  }
  if (req.method !== 'POST') throw new HttpError(404, 'not found');

  // one file per request: the raw bytes, the file name in ?name=; only before the interview starts
  if (action === 'materials') {
    if (!b.materialsMode || b.kind !== 'new') throw new HttpError(400, 'This build takes no files.');
    if (b.phase !== 'interview' || b.session) return send(res, 409, { error: 'phase' });
    const data = await readBytes(req, MAX_MATERIAL_BYTES);
    const refused = addMaterial(b, url.searchParams.get('name') ?? '', data);
    if (refused) throw new HttpError(400, refused);
    saveBuild(b);
    return send(res, 200, b);
  }
  if (action === 'stop') {
    await stopBuild(bid);
    return send(res, 200, getBuild(bid));
  }
  if (action === 'turn') {
    const { message } = await readJson(req);
    if (message !== null && typeof message !== 'string') throw new HttpError(400, 'message must be a string or null');
    if (b.phase !== 'interview' && b.phase !== 'outline') return send(res, 409, { error: 'phase' });
    if (isBusy(bid)) return send(res, 409, { error: 'busy' });
    needCredits(user.id);
    return stream(res, bid, (write) => interviewTurn(bid, message, write), () => abortRun(bid));
  }
  if (action === 'comments') {
    const { path: file, text } = await readJson(req);
    if (b.phase !== 'review') return send(res, 409, { error: 'phase' });
    if (typeof file !== 'string' || !draftFiles(bid).includes(file)) throw new HttpError(400, 'path must be a draft file');
    if (typeof text !== 'string' || !text.trim() || text.trim().length > 2000) throw new HttpError(400, 'text is required, at most 2000 characters');
    b.comments = [...(b.comments ?? []), { path: file, text: text.trim(), at: new Date().toISOString() }];
    saveBuild(b);
    return send(res, 200, b);
  }
  if (action === 'fix') {
    if (b.phase !== 'review') return send(res, 409, { error: 'phase' });
    if (isBusy(bid)) return send(res, 409, { error: 'busy' });
    needCredits(user.id);
    return stream(res, bid, (write) => fixAll(bid, write), () => abortRun(bid));
  }
  if (action === 'approve' || action === 'resume') {
    if (isBusy(bid)) return send(res, 409, { error: 'busy' });
    if (action === 'approve') {
      if (b.phase !== 'outline' || !b.outline) return send(res, 409, { error: 'phase' });
      b.units = unitsFor(b.outline);
    } else if (b.phase !== 'stopped') return send(res, 409, { error: 'phase' });
    needCredits(user.id);
    b.phase = 'generating';
    saveBuild(b);
    startGeneration(bid);
    return send(res, 200, getBuild(bid));
  }
  if (action === 'publish') {
    if (b.phase !== 'review') return send(res, 409, { error: 'phase' });
    const r = publishBuild(bid);
    if ('errors' in r) return send(res, 409, { error: 'invalid', errors: r.errors });
    if (b.kind === 'new') claimCourse(b.courseId, user);
    else if (b.kind === 'translate') claimTranslation(b.courseId, b.sourceCourseId!, user);
    else resubmitCourse(user, b.courseId);
    return send(res, 200, r);
  }
  throw new HttpError(404, 'not found');
}

// a new course belongs to its creator, and to their team unless a platform Admin made it (then it is public)
function claimCourse(courseId: string, user: User): void {
  setCourseOwner(courseId, user.id);
  setCourseTeam(courseId, newCourseTeam(user));
  submitCourse(user, courseId);
}

// a translation belongs to the author who started it and to the team of the course it came from (public stays public)
function claimTranslation(courseId: string, sourceId: string, user: User): void {
  setCourseOwner(courseId, user.id);
  setCourseTeam(courseId, courseTeams()[sourceId] ?? null);
  submitCourse(user, courseId);
}

const BLOCKED = { error: 'blocked' };
const userJson = (u: User, acceptLanguage?: string) => ({ id: u.id, name: u.name, email: u.email, courseLanguage: courseLanguageOf(u, acceptLanguage), perms: effectivePerms(u), canAuthor: canAuthor(u), ...(u.admin ? { admin: true } : {}), ...(u.plan ? { plan: u.plan } : {}), credits: creditsJson(u) });

// sign in (or sign up) by email, the session cookie is just the user id
async function handleSession(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  if (req.method === 'POST') {
    const { name, email, inviteCode, planId } = await readJson(req);
    if (typeof name !== 'string' || !name.trim()) throw new HttpError(400, 'Enter your name.');
    if (typeof email !== 'string' || !email.includes('@')) throw new HttpError(400, 'Enter a valid email address.');
    // a bad code stops everything: the user is not created
    const code = typeof inviteCode === 'string' && inviteCode.trim() ? inviteCode : null;
    if (code) {
      businessByCode(code);
      const known = listUsers().find((u) => u.email === normalizeEmail(email));
      if (known && businessOf(known.id)) throw new HttpError(409, 'You are already in a team.');
    }
    const isNew = !listUsers().some((u) => u.email === normalizeEmail(email));
    const user = signIn(name, email);
    if (user.blocked) return send(res, 403, BLOCKED);
    if (code) joinBusiness(code, user.id);
    if (isNew) startPlan(user, planId, !!code);        // returning users keep what they have: the choice is ignored
    res.setHeader('set-cookie', `${COOKIE}=${user.id}; Path=/; SameSite=Lax; Max-Age=31536000; HttpOnly`);
    return send(res, 200, userJson(getUser(user.id)!, req.headers['accept-language']));
  }
  if (req.method === 'DELETE') {
    res.setHeader('set-cookie', `${COOKIE}=; Path=/; SameSite=Lax; Max-Age=0; HttpOnly`);
    return send(res, 200, { ok: true });
  }
  const user = userFromCookie(req.headers.cookie);
  if (!user) return send(res, 401, { error: 'no-user' });
  if (user.blocked) return send(res, 403, BLOCKED);
  return send(res, 200, userJson(user, req.headers['accept-language']));
}

function businessJson(userId: string) {
  const b = businessOf(userId);
  if (!b) return null;
  const u = getUser(userId)!;
  const admin = isTeamAdmin(u);
  const archived = archivedCourses();
  const visible = visibility(u);
  // nobody new starts an archived course, and a course the member cannot see is not theirs to start
  const assigned = assignedJson(b).filter((a) => (!archived[a.courseId] || runsOf(a.courseId, userId).length) && (visible(a.courseId) || runsOf(a.courseId, userId).length));
  return { id: b.id, name: b.name, language: teamLanguage(b), role: admin ? 'admin' : 'member', ...(admin ? { inviteCode: formatCode(b.inviteCode) } : {}), assigned };
}

async function handleBusiness(req: http.IncomingMessage, res: http.ServerResponse, parts: string[], user: User): Promise<void> {
  const [, , sub, uid, action] = parts;
  const method = req.method;
  if (parts.length === 2 && method === 'GET') return send(res, 200, businessJson(user.id));
  if (parts.length === 2 && method === 'POST') {
    const { name } = await readJson(req);
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) throw new HttpError(400, 'Enter a team name (up to 60 characters).');
    createBusiness(name, user.id);
    return send(res, 200, businessJson(user.id));
  }
  if (sub === 'join' && method === 'POST') {
    const { code } = await readJson(req);
    if (typeof code !== 'string') throw new HttpError(400, 'code is required');
    joinBusiness(code, user.id);
    return send(res, 200, businessJson(user.id));
  }
  if (sub === 'leave' && method === 'POST') {
    leaveBusiness(user.id);
    return send(res, 200, { ok: true });
  }

  // everything below is for the Team Admins of the caller's own business
  const b = businessOf(user.id);
  if (!b || !isTeamAdmin(user)) throw new HttpError(403, 'not-admin');
  if (sub === 'team' && method === 'GET') return send(res, 200, teamJson(b));
  if (sub === 'course-approvals' && method === 'GET') return send(res, 200, pendingJson(b.id));
  if (sub === 'credit-requests') {
    if (parts.length === 3 && method === 'GET') return send(res, 200, memberRequestsJson(b.id));
    if (parts.length === 5 && method === 'POST' && action === 'decline') { declineMemberRequest(b.id, uid); return send(res, 200, memberRequestsJson(b.id)); }
  }
  if (sub === 'language' && parts.length === 3 && method === 'POST') {
    const { language } = await readJson(req);
    if (!isLanguage(language)) throw new HttpError(400, 'Choose a course language.');
    setTeamLanguage(b, language);
    return send(res, 200, businessJson(user.id));
  }
  if (sub === 'invite' && uid === 'reset' && method === 'POST') { resetCode(b); return send(res, 200, businessJson(user.id)); }
  if (sub === 'assigned' && method === 'PUT') {
    const { courseIds } = await readJson(req);
    // a Team Admin assigns the team's own courses (ones assigned before stay assignable)
    const teams = courseTeams();
    const waiting = approvals();
    const known = new Set(listCourses().map((c) => c.id).filter((c) => !waiting[c] && (teams[c] === b.id || b.assigned.includes(c))));
    if (!Array.isArray(courseIds) || courseIds.some((c) => typeof c !== 'string' || !known.has(c))) throw new HttpError(400, 'courseIds must be courses of your team');
    setAssigned(b, courseIds);
    return send(res, 200, businessJson(user.id));
  }
  if (sub === 'members' && uid) {
    if (!b.members.includes(uid)) throw new HttpError(404, 'member not found');
    if (method === 'GET' && !action) return send(res, 200, memberJson(b, uid));
    if (method === 'POST' && action === 'perms') { setMemberPerms(b, uid, permsFrom(await readJson(req))); return send(res, 200, { ok: true }); }
    if (method === 'POST' && action === 'remove') {
      if (uid === user.id) throw new HttpError(400, 'To remove yourself, use Leave team in the account menu.');
      removeMember(b, uid);
      return send(res, 200, { ok: true });
    }
  }
  throw new HttpError(404, 'not found');
}

// the team perms of a request body, each a boolean
function permsFrom(body: any): { teamLearner: boolean; teamAuthor: boolean; teamAdmin: boolean } {
  const p = body?.perms;
  if (!p || typeof p !== 'object' || (['teamLearner', 'teamAuthor', 'teamAdmin'] as const).some((k) => typeof p[k] !== 'boolean')) throw new HttpError(400, 'perms must give teamLearner, teamAuthor and teamAdmin as true or false');
  return { teamLearner: p.teamLearner, teamAuthor: p.teamAuthor, teamAdmin: p.teamAdmin };
}

const num = (v: unknown, what: string, min = 0, max = Infinity): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new HttpError(400, `${what} must be a number${max === Infinity ? '' : ` from ${min} to ${max}`}`);
  return v;
};

// the settings body is partial: each Settings card saves only its own fields; whatever is present is checked and applied
function applySettings(cur: AdminSettings, b: any): AdminSettings {
  const s = { ...cur };
  for (const k of ['tutorModel', 'gradingModel', 'builderModel'] as const) if (k in b) {
    if (!MODELS.includes(b[k])) throw new HttpError(400, `${k} must be ${MODELS.join(', ')}`);
    s[k] = b[k];
  }
  for (const k of ['learnerCourseLimit', 'authorCreateLimit'] as const) if (k in b) {
    if ((b[k] ?? null) !== null && (!Number.isInteger(b[k]) || b[k] < 0)) throw new HttpError(400, `${k} must be a whole number or null`);
    s[k] = b[k] ?? null;
  }
  if ('rates' in b) {                                  // a null rate means the list price
    const rates: Record<string, Rates> = {};
    for (const m of MODELS) {
      const r = b.rates?.[m];
      if (!r) throw new HttpError(400, `rates for ${m} are missing`);
      rates[m] = Object.fromEntries(RATE_KINDS.map((k) => [k, r[k] === null ? LIST_RATES[m][k] : num(r[k], `${m} ${k} rate`)])) as Rates;
    }
    s.rates = rates;
  }
  if ('markupPercent' in b) s.markupPercent = num(b.markupPercent, 'markupPercent');
  if ('freeStartUser' in b) s.freeStartUser = num(b.freeStartUser, 'freeStartUser');
  if ('freeStartTeam' in b) s.freeStartTeam = num(b.freeStartTeam, 'freeStartTeam');
  if ('alertPercent' in b) s.alertPercent = num(b.alertPercent, 'alertPercent', 0, 100);
  if ('plans' in b) {
    if (!Array.isArray(b.plans)) throw new HttpError(400, 'plans must be a list');
    s.plans = b.plans.map((p: any) => {
      if (typeof p?.name !== 'string' || !p.name.trim() || p.name.trim().length > 40) throw new HttpError(400, 'Every plan needs a name (up to 40 characters).');
      return { id: typeof p.id === 'string' && p.id ? p.id : crypto.randomBytes(4).toString('hex'), name: p.name.trim(), credits: num(p.credits, 'plan credits', 1),
        discountPercent: num(p.discountPercent ?? 0, 'plan discount', 0, 99) };
    });
  }
  return s;
}

// a plan as the pages show it: its price in USD comes from the credits and the discount
const planJson = (p: Plan) => ({ ...p, price: planPrice(p), estimates: estimatesFor(p.credits), repliesPerLesson: AVERAGES.tutorRepliesPerLesson });

const scanJson = (s: Scan | null) => ({ ...s, available: availableModels(s) });

const cleanName = (name: unknown, what: string): string => {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) throw new HttpError(400, `Enter a ${what} name (up to 60 characters).`);
  return name.trim();
};

// platform admins: every user and company
async function handleAdmin(req: http.IncomingMessage, res: http.ServerResponse, parts: string[], user: User): Promise<void> {
  if (!user.admin) throw new HttpError(403, 'not-admin');
  const [, , sub, id, action, uid] = parts;
  const method = req.method;
  if (sub === 'course-approvals' && method === 'GET') return send(res, 200, pendingJson());
  if (sub === 'users') {
    if (parts.length === 3 && method === 'GET') return send(res, 200, usersJson());
    if (!getUser(id)) throw new HttpError(404, 'user not found');
    if (action === 'limits' && method === 'POST') {
      const { courseLimit, createLimit } = await readJson(req);
      for (const v of [courseLimit, createLimit]) if (v !== null && (!Number.isInteger(v) || v < 0)) throw new HttpError(400, 'limits must be whole numbers or null');
      setLimits(id, courseLimit, createLimit);
      return send(res, 200, { ok: true });
    }
    if (action === 'perms' && method === 'POST') {
      const { perms, admin } = await readJson(req);
      if (!perms || typeof perms !== 'object' || typeof admin !== 'boolean' || PERMS.some((p) => typeof perms[p] !== 'boolean')) throw new HttpError(400, 'perms must give every permission as true or false, and admin too');
      setPerms(id, Object.fromEntries(PERMS.filter((p) => perms[p]).map((p) => [p, true])), admin);
      return send(res, 200, { ok: true });
    }
    if (action === 'block' && method === 'POST') {
      if (id === user.id) throw new HttpError(400, 'You cannot block yourself.');
      setBlocked(id, (await readJson(req)).on === true);
      return send(res, 200, { ok: true });
    }
    if (action === 'rename' && method === 'POST') { renameUser(id, cleanName((await readJson(req)).name, 'user')); return send(res, 200, { ok: true }); }
    if (!action && method === 'DELETE') { deleteUser(id, user.id); return send(res, 200, { ok: true }); }
  }
  if (sub === 'settings' && parts.length === 3) {
    if (method === 'GET') return send(res, 200, { ...getSettings(), listRates: LIST_RATES, averages: AVERAGES });
    if (method === 'PUT') {
      saveSettings(applySettings(getSettings(), await readJson(req)));
      return send(res, 200, getSettings());
    }
  }
  if (sub === 'credit-requests') {
    if (parts.length === 3 && method === 'GET') return send(res, 200, requestsJson());
    if (parts.length === 5 && method === 'POST' && (action === 'approve' || action === 'decline')) { handleRequest(id, action === 'approve'); return send(res, 200, requestsJson()); }
  }
  if (sub === 'gift' && parts.length === 3 && method === 'POST') {
    const { userId, teamId, credits } = await readJson(req);
    gift({ userId, teamId }, credits);
    return send(res, 200, { ok: true });
  }
  if (sub === 'scan' && parts.length === 3) {
    if (method === 'GET') return send(res, 200, scanJson(readScan()));
    if (method === 'POST') return send(res, 200, scanJson(await scan(true)));
  }
  if (sub === 'companies') {
    if (parts.length === 3 && method === 'GET') return send(res, 200, companiesJson());
    // a new team (company) with its main user, who sees every member's progress
    if (parts.length === 3 && method === 'POST') {
      const { name, adminId } = await readJson(req);
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) throw new HttpError(400, 'Enter a team name (up to 60 characters).');
      if (typeof adminId !== 'string' || !getUser(adminId)) throw new HttpError(400, 'Choose the team’s main user.');
      createBusiness(name, adminId);
      return send(res, 200, companiesJson());
    }
    const b = getBusiness(id);
    if (!b) throw new HttpError(404, 'Team not found.');
    if (action === 'team' && method === 'GET') return send(res, 200, { ...teamJson(b), company: companyJson(b) });
    if (action === 'members' && uid && method === 'GET') {
      if (!b.members.includes(uid)) throw new HttpError(404, 'member not found');
      return send(res, 200, { ...memberJson(b, uid), company: companyJson(b) });
    }
    if (action === 'rename' && method === 'POST') { renameBusiness(b, cleanName((await readJson(req)).name, 'team')); return send(res, 200, { ok: true }); }
    if (!action && method === 'DELETE') { deleteBusiness(b); return send(res, 200, { ok: true }); }
  }
  throw new HttpError(404, 'not found');
}

// the owner moves the course folder aside (restorable by hand); other learners' runs stay on disk but drop out of the lists
function deleteCourse(course: Course): void {
  const target = path.join(dataDir(), 'deleted-courses', `${course.id}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.renameSync(course.dir, target);
  removeCourseOwner(course.id);
  clearApproval(course.id);
}

// the main page before sign-in: the two public courses added last (course.yaml creation time), archived and team ones left out
// `lang`: the viewer's browser language; courses in it, or English when there is none in it
export function latestCourses(n = 2, lang?: string) {
  const archived = archivedCourses();
  const teams = courseTeams();
  const waiting = approvals();
  const open = listCourses().filter((c) => !archived[c.id] && !teams[c.id] && !waiting[c.id]);
  const want = isLanguage(lang) && open.some((c) => c.language === lang) ? lang : 'en';
  return open.filter((c) => c.language === want)
    .map((c) => ({ c, at: fs.statSync(path.join(c.dir, 'course.yaml')).birthtimeMs }))
    .sort((a, b) => b.at - a.at).slice(0, n)
    .map(({ c }) => ({ id: c.id, title: c.title, icon: c.icon, color: c.color, category: c.category || null, language: c.language,
      description: c.description.length > 140 ? c.description.slice(0, 137).trimEnd() + '…' : c.description,
      lessons: c.items.filter((i) => i.kind === 'lesson').length, ...estimateFields(c.id) }));
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  const parts = url.pathname.split('/').filter(Boolean);          // ['api', 'courses'|'enrollments'|'dashboard', id?, action?]
  const [, kind, id, action] = parts;
  if (kind === 'session') return handleSession(req, res);
  if (kind === 'latest-courses' && req.method === 'GET') return send(res, 200, latestCourses(2, url.searchParams.get('lang') ?? undefined));
  // the main page before sign-in: the plans and the free credits a new user starts with
  if (kind === 'public-plans' && req.method === 'GET') {
    const st = getSettings();
    const freeCredits = Math.round(st.freeStartUser * 100);
    return send(res, 200, { freeCredits, freeEstimates: estimatesFor(freeCredits), repliesPerLesson: AVERAGES.tutorRepliesPerLesson, plans: st.plans.map(planJson) });
  }
  const user = userFromCookie(req.headers.cookie);
  if (!user) return send(res, 401, { error: 'no-user' });
  if (user.blocked) return send(res, 403, BLOCKED);
  if (req.method === 'GET' && kind === 'dashboard' && parts.length === 2) return send(res, 200, dashboardJson(user.id));
  if (req.method === 'GET' && kind === 'courses' && parts.length === 2) return send(res, 200, listJson(user));
  if (req.method === 'GET' && kind === 'courses' && id && parts.length === 3) {
    const course = openCourseOr404(id, user);
    // what the course has cost so far: only for those who run it
    const creditsUsed = canManage(user, id) || canApprove(user, id) ? creditsByCourse(id).total : null;
    const visible = visibility(user);
    const archived = archivedCourses();
    const translations = translationsOf(listCourses(), course, (t) => visible(t.id) && !archived[t.id]);
    return send(res, 200, { ...syllabusJson(course), rating: ratingOf(id, user.id), ...estimateFields(id), creditsUsed, translations });
  }
  // a waiting (or rejected) course is approved or rejected by an Admin or the Team Admin of its team; one they cannot see is a missing course
  if (req.method === 'POST' && kind === 'courses' && (action === 'approve' || action === 'reject') && parts.length === 4) {
    openCourseOr404(id, user);
    if (!canApprove(user, id)) throw new HttpError(403, 'not-approver');
    if (!approvals()[id]) throw new HttpError(409, 'not-waiting');
    if (action === 'approve') clearApproval(id);
    else {
      const { reason } = await readJson(req);
      if (reason !== undefined && (typeof reason !== 'string' || reason.length > 500)) throw new HttpError(400, 'reason must be text of at most 500 characters');
      markRejected(id, user.id, (reason ?? '').trim());
    }
    return send(res, 200, { ok: true });
  }
  // an uploaded course file: a new course is owned by the uploader, an existing one can only be replaced by its owner or an admin
  if (req.method === 'POST' && kind === 'courses' && id === 'upload' && parts.length === 3) {
    requireAuthor(user);
    const body = await readJson(req);
    const courseId = courseIdOf(body);
    const exists = fs.existsSync(path.join(coursesDir(), courseId, 'course.yaml'));
    if (exists && !canManage(user, courseId)) throw new HttpError(403, 'not-owner');
    const over = !exists && checkCreateLimit(user);
    if (over) return refuse(res, over);
    const r = installCourse(body);
    if ('errors' in r) return send(res, 409, { error: 'invalid', errors: r.errors });
    if (!exists) claimCourse(courseId, user);
    else resubmitCourse(user, courseId);
    return send(res, 200, { courseId, replaced: exists });
  }
  if (req.method === 'GET' && kind === 'courses' && action === 'export' && parts.length === 4) {
    const course = courseOr404(id);
    requireOwner(course.id, user);
    res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${course.id}-course-${new Date().toISOString().slice(0, 10)}.json"` });
    return void res.end(JSON.stringify(exportCourse(course)));
  }
  // a downloaded progress file comes back as a new run of this user
  if (req.method === 'POST' && kind === 'courses' && action === 'progress' && parts.length === 4) {
    const course = openCourseOr404(id, user);
    const over = checkCourseLimit(user, course.id);
    if (over) return refuse(res, over);
    const p = importProgress(await readJson(req), course.id, user.id);
    return send(res, 200, { id: p.id, runNumber: runNumber(p) });
  }
  // the learner's own course language (Profile page)
  if (kind === 'profile' && id === 'language' && parts.length === 3 && req.method === 'POST') {
    const { language } = await readJson(req);
    if (!isLanguage(language)) throw new HttpError(400, 'Choose a course language.');
    setCourseLanguage(user.id, language);
    return send(res, 200, { ok: true });
  }
  if (kind === 'credits' && parts.length === 2 && req.method === 'GET') return send(res, 200, creditsJson(user));
  if (kind === 'credits' && id === 'request' && parts.length === 3 && req.method === 'POST') {
    const body = await readJson(req);
    if (body.planId !== undefined) requestPlan(user, body.planId); else requestCustom(user, body.credits, body.note);
    return send(res, 200, creditsJson(user));
  }
  if (kind === 'plans' && parts.length === 2 && req.method === 'GET') return send(res, 200, getSettings().plans.map(planJson));
  if (kind === 'builds') return handleBuilds(req, res, url, parts, user);
  if (kind === 'business') return handleBusiness(req, res, parts, user);
  if (kind === 'admin') return handleAdmin(req, res, parts, user);

  if (req.method === 'DELETE' && kind === 'courses' && id && parts.length === 3) {
    const course = courseOr404(id);
    requireOwner(course.id, user);
    deleteCourse(course);
    return send(res, 200, { ok: true });
  }

  // delete forever: only an archived course, by whoever manages it
  if (kind === 'courses' && ((req.method === 'GET' && action === 'delete-check') || (req.method === 'DELETE' && action === 'forever')) && parts.length === 4) {
    const course = courseOr404(id);
    requireOwner(id, user);
    if (!archivedCourses()[id]) return send(res, 409, { error: 'not-archived' });
    if (req.method === 'GET') return send(res, 200, deleteCheck(course));
    for (const r of runsOf(id)) await stopTurn(r.id);
    deleteForever(course);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'POST' && kind === 'courses' && (action === 'archive' || action === 'unarchive') && parts.length === 4) {
    courseOr404(id);
    requireOwner(id, user);
    setArchived(id, action === 'archive', user.id);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'GET' && kind === 'courses' && action === 'insights' && parts.length === 4) {
    courseOr404(id);
    requireOwner(id, user);
    return send(res, 200, courseInsights(id));
  }

  // one rating per learner, only from those who have a run
  if (req.method === 'POST' && kind === 'courses' && action === 'rating' && parts.length === 4) {
    courseOr404(id);
    const { stars } = await readJson(req);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new HttpError(400, 'stars must be an integer 1-5');
    if (!runsOf(id, user.id).length) throw new HttpError(403, 'no-run');
    setRating(id, user.id, stars);
    return send(res, 200, ratingOf(id, user.id));
  }

  // a new run of a course, for both "Start" and "Start over"
  if (req.method === 'POST' && kind === 'courses' && action === 'enroll') {
    const course = openCourseOr404(id, user);
    if (archivedCourses()[course.id]) return send(res, 409, { error: 'archived' });
    const over = checkCourseLimit(user, course.id);
    if (over) return refuse(res, over);
    const s = validate(await readJson(req));
    if (s.passMark === undefined) throw new HttpError(400, 'passMark is required');
    const p = createEnrollment(course, s.passMark, 'claude', getSettings().tutorModel, user.id);
    return send(res, 200, { id: p.id, runNumber: runNumber(p) });
  }

  if (kind !== 'enrollments' || !id) throw new HttpError(404, 'not found');
  // a run of a course deleted forever keeps only its history: the page, export, study time, bin and delete work, the rest is gone
  const run = enrollmentOr404(id, user);
  if (run.courseRemoved) {
    if (req.method === 'GET' && parts.length === 3) return send(res, 200, { removed: run.courseRemoved, enrollment: run });
    const open = (req.method === 'GET' && (action === 'export' || action === 'study-time')) || (req.method === 'POST' && (action === 'bin' || action === 'restore'))
      || (req.method === 'DELETE' && parts.length === 3);
    if (!open) return send(res, 410, { error: 'course-removed' });
  }
  if (action === 'player') return handlePlayer(req, res, id, parts);
  if (action === 'week') return handleWeek(req, res, id, parts);
  if (req.method === 'GET' && parts.length === 3) return send(res, 200, detailJson(id, user));
  if (req.method === 'GET' && action === 'items' && parts.length === 5) return send(res, 200, itemJson(id, decodeURIComponent(parts[4]), user));
  const p = enrollmentOr404(id, user);

  if (req.method === 'GET' && action === 'export' && parts.length === 4) {
    res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${progressFileName(p.courseId)}"` });
    return void res.end(JSON.stringify(exportProgress(id)));
  }

  if (req.method === 'GET' && action === 'study-time' && parts.length === 4) {
    return send(res, 200, { periods: readPeriods(id), total: readActivity(id)?.total ?? 0 });
  }

  if (req.method === 'GET' && action === 'certificate' && parts.length === 4) return send(res, 200, certificateJson(id));

  if (action === 'review' && parts.length === 4) {
    if (req.method === 'GET') {
      const c = courseOr404(p.courseId);
      return send(res, 200, { course: { id: c.id, title: c.title, icon: c.icon, color: c.color }, items: reviewItems(id) });
    }
    if (req.method === 'POST') {
      const { itemId, stepId, answer } = await readJson(req);
      return send(res, 200, answerReview(id, itemId, stepId, answer));
    }
  }

  if (req.method === 'PATCH' && action === 'settings') {
    const s = validate(await readJson(req));
    saveProgress({ ...p, ...s });
    return send(res, 200, getProgress(id));
  }

  if (req.method === 'POST' && (action === 'bin' || action === 'restore')) {
    if (action === 'bin') {
      await stopTurn(id);
      saveProgress({ ...getProgress(id)!, binnedAt: new Date().toISOString() });
    } else {
      const { binnedAt: _, ...rest } = p;
      saveProgress(rest);
    }
    return send(res, 200, getProgress(id));
  }

  if (req.method === 'DELETE' && parts.length === 3) {
    await stopTurn(id);
    deleteEnrollment(id);
    return send(res, 200, { ok: true });
  }

  // heartbeat of the open console: counts time on screen
  if (req.method === 'POST' && action === 'active') {
    const { itemId, stepId, first } = await readJson(req);
    if (typeof itemId !== 'string' || !itemId) throw new HttpError(400, 'itemId is required');
    if (stepId !== null && stepId !== undefined && typeof stepId !== 'string') throw new HttpError(400, 'stepId must be a string or null');
    recordBeat(id, itemId, stepId ?? null, first === true);
    return send(res, 200, { ok: true });
  }

  // a learner's note on the lesson (and step) they are on
  if (req.method === 'POST' && action === 'comments') {
    const { itemId, stepId, text } = await readJson(req);
    if (typeof text !== 'string' || !text.trim() || text.trim().length > 2000) throw new HttpError(400, 'text is required, at most 2000 characters');
    if (typeof itemId !== 'string' || !courseOr404(p.courseId).items.some((i) => i.id === itemId)) throw new HttpError(400, 'itemId must be a lesson of the course');
    if (stepId !== null && stepId !== undefined && typeof stepId !== 'string') throw new HttpError(400, 'stepId must be a string or null');
    return send(res, 200, addComment(p.courseId, user.id, itemId, stepId ?? null, text.trim()));
  }

  if (req.method === 'POST' && action === 'stop') {
    await stopTurn(id);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'POST' && action === 'turn') {
    const { message } = await readJson(req);
    if (message !== null && typeof message !== 'string') throw new HttpError(400, 'message must be a string or null');
    if (playerCtx(id)) return send(res, 409, { error: 'steps-mode' });   // lessons with steps have no free chat
    if (isBusy(id)) return send(res, 409, { error: 'busy' });
    needCredits(user.id);
    return stream(res, id, (write) => runTurn(id, message, write));
  }
  throw new HttpError(404, 'not found');
}

export function createServer(): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      const brandFile = req.method === 'GET' && /^\/brand\/[\w-]+(?:\/[\w-]+)*\.(?:svg|png|ico)$/.test(url.pathname) ? path.join(ROOT, 'public', url.pathname) : null;
      if (brandFile && fs.existsSync(brandFile)) {
        res.writeHead(200, { 'content-type': BRAND_TYPES[path.extname(brandFile)], 'cache-control': 'public, max-age=3600' });
        return void res.end(fs.readFileSync(brandFile));
      }
      const entry = req.method === 'GET' ? STATIC[url.pathname] : undefined;
      if (!entry) throw new HttpError(404, 'not found');
      res.writeHead(200, { 'content-type': entry[1] });
      res.end(fs.readFileSync(path.join(ROOT, 'public', entry[0])));
    } catch (e) {
      if (res.headersSent) return res.end();
      send(res, (e as { status?: number }).status ?? 500, { error: (e as Error).message });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4317);
  ensureAdmin();
  backfillAllMessages();
  recoverBuilds();
  ensureEstimates();
  void scan(false);        // the CLI's auth status is free; model probes wait for the admin's Re-scan
  createServer().listen(port, '127.0.0.1', () => console.log(`Maestrivo on http://127.0.0.1:${port}`));
}
