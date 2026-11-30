import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.ts';
import type { Course } from './courses.ts';
import type { GradedItem, Result, RubricItem } from './grading.ts';
import { appendPeriod, emptyKinds, kindOf } from './study-time.ts';
import type { Kinds } from './study-time.ts';
import { loadCourse } from './courses.ts';

export type Engine = 'claude';
export type Progress = { id: string;               // enrollment id = directory name, not stored in progress.json
  userId?: string;                  // the learner the run belongs to
  courseId: string; passMark: number; engine: Engine; model: string;
  position: string;                 // item id, or 'completed'
  stepIndex?: number;               // steps mode: index of the current step of the position's lesson (missing = 0)
  startedAt: string; lastActivityAt: string;
  binnedAt?: string;                // set while the course sits in the recycle bin
  courseRemoved?: { title: string; icon: string; color: string; at: string };   // the course was deleted forever; the run keeps its history
  // position and context describe the CLI session: where it started (its system prompt holds that lesson) and how many
  // input tokens (new + cached) its last turn used
  session: { engine: Engine; id: string; turns: number; passMarkSeen: number; position: string; context: number } | null;
  tokens: { input: number; cached?: number; output: number } };   // input = new (uncached); cached missing in old data

export type AttemptRecord =
  | { type: 'rubric'; assessmentId: string; gateId: string; stepId?: string; kind: 'practice' | 'assessment'; scenario: string; items: RubricItem[]; at: string }
  | { type: 'grade' | 'correction'; assessmentId: string; result: Result; feedback: string; reason?: string; at: string }
  | { type: 'step'; itemId: string; stepId: string; answer: string; correct: boolean; at: string };   // a choice/short answer

// itemId: the enrollment position when the message was written; backfillMessages tags older untagged ones
export type Message = { role: 'learner' | 'tutor' | 'system'; text: string; at: string; itemId?: string; threadId?: string };
export const CAUSES = ['unclear-material', 'missing-prerequisite', 'misconception', 'slip', 'tutor-error', 'generated-variant'] as const;
export type Cause = typeof CAUSES[number];
// stepId: the step the correction belongs to, when it came from a thread (chat mode has none)
export type Correction = { itemId: string; enrollmentId: string; courseId: string; at: string; stepId?: string;
  concept: string; learnerSaid: string; correction: string; cause: Cause };
// seconds on screen, summed from the console's heartbeats; no history lines
// open: the study period still running (ms times, seconds per kind); a gap closes it into sessions.jsonl
export type Activity = { total: number; lastBeatAt: number; items: Record<string, { total: number; steps: Record<string, number> }>;
  open?: { start: number; end: number; kinds: Kinds } };
export const BEAT_CAP_S = 45;    // a gap longer than this between two beats is a pause: nothing is counted for it
export type Recap = { itemId: string; text: string; at: string };

export function enrollmentDir(eid: string): string {
  return path.join(dataDir(), 'enrollments', eid);
}

function file(eid: string, name: string): string {
  const dir = enrollmentDir(eid);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

function readJsonl<T>(p: string): T[] {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
}

export function getProgress(eid: string): Progress | null {
  const p = path.join(enrollmentDir(eid), 'progress.json');
  return fs.existsSync(p) ? { ...JSON.parse(fs.readFileSync(p, 'utf8')), id: eid } : null;
}

export function saveProgress(p: Progress): void {
  const { id, ...stored } = p;
  fs.writeFileSync(file(id, 'progress.json'), JSON.stringify(stored, null, 2));
}

// every enrollment, oldest first
export function listEnrollments(): Progress[] {
  const root = path.join(dataDir(), 'enrollments');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).flatMap((eid) => getProgress(eid) ?? [])
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
}

// userId given: only that learner's runs; omitted: everybody's (insights)
export function runsOf(courseId: string, userId?: string): Progress[] {
  return listEnrollments().filter((p) => p.courseId === courseId && (userId === undefined || p.userId === userId));
}

// 1-based order of the learner's runs of the course by startedAt
export function runNumber(p: Progress): number {
  return runsOf(p.courseId, p.userId).findIndex((r) => r.id === p.id) + 1;
}

// a free run id: <courseId>-<YYYYMMDD-HHmmss>, with -2, -3... when taken
export function nextRunId(courseId: string): string {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  let id = `${courseId}-${stamp}`;
  for (let n = 2; fs.existsSync(enrollmentDir(id)); n++) id = `${courseId}-${stamp}-${n}`;
  return id;
}

export function createEnrollment(course: Course, passMark: number, engine: Engine, model: string, userId?: string): Progress {
  const now = new Date().toISOString();
  const id = nextRunId(course.id);
  const p: Progress = {
    id, ...(userId ? { userId } : {}), courseId: course.id, passMark, engine, model, position: course.items[0].id,
    startedAt: now, lastActivityAt: now, session: null, tokens: { input: 0, output: 0 },
  };
  saveProgress(p);
  return p;
}

export function deleteEnrollment(eid: string): void {
  fs.rmSync(enrollmentDir(eid), { recursive: true, force: true });
}

export function appendAttempt(eid: string, r: AttemptRecord): void {
  fs.appendFileSync(file(eid, 'attempts.jsonl'), JSON.stringify(r) + '\n');
}

export function readAttempts(eid: string): AttemptRecord[] {
  return readJsonl<AttemptRecord>(path.join(enrollmentDir(eid), 'attempts.jsonl'));
}

export function appendMessage(eid: string, m: Message): void {
  const tagged: Message = { ...m, itemId: m.itemId ?? getProgress(eid)?.position };
  fs.appendFileSync(file(eid, 'messages.jsonl'), JSON.stringify(tagged) + '\n');
}

export function readMessages(eid: string): Message[] {
  return readJsonl<Message>(path.join(enrollmentDir(eid), 'messages.jsonl'));
}

// Tags messages saved before lesson tagging existed, from the recaps timeline: a recap marks leaving its item at `at`, so
// messages up to the first recap belong to its item, those up to the next recap to the next item, and later ones to the
// current position. Rewrites messages.jsonl only when something was untagged.
export function backfillMessages(eid: string): void {
  const p = getProgress(eid);
  const messages = readMessages(eid);
  if (!p || messages.every((m) => m.itemId)) return;
  const recaps = readJsonl<Recap>(path.join(enrollmentDir(eid), 'recaps.jsonl'));
  const tagged = messages.map((m) => m.itemId ? m : { ...m, itemId: recaps.find((r) => m.at <= r.at)?.itemId ?? p.position });
  fs.writeFileSync(file(eid, 'messages.jsonl'), tagged.map((m) => JSON.stringify(m) + '\n').join(''));
}

export function backfillAllMessages(): void {
  for (const p of listEnrollments()) backfillMessages(p.id);
}

export function appendCorrection(eid: string, c: Correction): void {
  fs.appendFileSync(file(eid, 'corrections.jsonl'), JSON.stringify(c) + '\n');
}

export function readCorrections(eid: string): Correction[] {
  return readJsonl<Correction>(path.join(enrollmentDir(eid), 'corrections.jsonl'));
}

export function appendRecap(eid: string, r: Recap): void {
  fs.appendFileSync(file(eid, 'recaps.jsonl'), JSON.stringify(r) + '\n');
}

// the latest recap per item (an item left twice keeps its newest), in the order the items were first left
export function readRecaps(eid: string): Recap[] {
  const latest = new Map<string, Recap>();
  for (const r of readJsonl<Recap>(path.join(enrollmentDir(eid), 'recaps.jsonl'))) latest.set(r.itemId, r);
  return [...latest.values()];
}

// a wrong choice/short answer the learner got right in review mode (review.jsonl); grades and progress are not touched
export type Reviewed = { itemId: string; stepId: string; answer: string; at: string };

export function appendReviewed(eid: string, r: Reviewed): void {
  fs.appendFileSync(file(eid, 'review.jsonl'), JSON.stringify(r) + '\n');
}

export function readReviewed(eid: string): Reviewed[] {
  return readJsonl<Reviewed>(path.join(enrollmentDir(eid), 'review.jsonl'));
}

export function readNotes(eid: string): string {
  const p = path.join(enrollmentDir(eid), 'learner-notes.md');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

// each note is one "- ..." entry, possibly spanning several lines
// "knows: ..." notes (terms the learner already knows) are always kept; other notes are bounded to the last n
export function lastNotes(eid: string, n: number): string {
  const entries = readNotes(eid).trim().split(/\n(?=- )/).filter(Boolean);
  const isKnows = (e: string) => /^- knows:/i.test(e);
  return [...entries.filter(isKnows), ...entries.filter((e) => !isKnows(e)).slice(-n)].join('\n');
}

export function appendNote(eid: string, text: string): void {
  fs.appendFileSync(file(eid, 'learner-notes.md'), `- ${text.trim()}\n`);
}

export function readCheckpoint(eid: string): string {
  const p = path.join(enrollmentDir(eid), 'checkpoint.md');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

export function writeCheckpoint(eid: string, md: string): void {
  fs.writeFileSync(file(eid, 'checkpoint.md'), md);
  const dir = path.join(enrollmentDir(eid), 'checkpoints');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, new Date().toISOString().replace(/:/g, '-') + '.md'), md);
}

// terms the learner already knows, lower-cased, from "knows: a, b" notes
export function knownTerms(eid: string): string[] {
  return readNotes(eid).split('\n').flatMap((l) => {
    const m = l.match(/^- knows:\s*(.+)$/i);
    return m ? m[1].split(',').map((t) => t.trim().toLowerCase()).filter(Boolean) : [];
  });
}

// A bounded AI conversation attached to one step of a lesson. Its messages live in messages.jsonl (tagged with threadId).
// week: the one-shot that writes a lesson's Week review; drill: the learner's answer to one of its practice drills.
// Both belong to a lesson, not to a step, so they have no stepId
export type ThreadMode = 'grade' | 'ask' | 'explain' | 'reason' | 'variant' | 'week' | 'drill';
// promptHash: the system prompt the thread's AI session started with; a resumed CLI session keeps its first system prompt
export type Thread = { id: string; itemId: string; stepId?: string; mode: ThreadMode; assessmentId?: string; drillId?: string;
                       sessionId: string | null; at: string; promptHash?: string };

function threadFile(eid: string, tid: string): string {
  const dir = path.join(enrollmentDir(eid), 'threads');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${tid}.json`);
}

export function saveThread(eid: string, t: Thread): void {
  fs.writeFileSync(threadFile(eid, t.id), JSON.stringify(t, null, 2));
}

export function getThread(eid: string, tid: string): Thread | null {
  const p = threadFile(eid, tid);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) as Thread : null;
}

export function listThreads(eid: string): Thread[] {
  const dir = path.join(enrollmentDir(eid), 'threads');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Thread)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

// questions the tutor parked for later ("Later" list)
export type Parked = { itemId: string; text: string; at: string };

export function appendParked(eid: string, q: Parked): void {
  fs.appendFileSync(file(eid, 'later.jsonl'), JSON.stringify(q) + '\n');
}

export function readParked(eid: string): Parked[] {
  return readJsonl<Parked>(path.join(enrollmentDir(eid), 'later.jsonl'));
}

export function readActivity(eid: string): Activity | null {
  const p = path.join(enrollmentDir(eid), 'activity.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
}

// one heartbeat: the time since the previous beat goes to the beat's lesson and step; the first beat after a pause adds nothing
export function recordBeat(eid: string, itemId: string, stepId: string | null, first: boolean, now = Date.now()): void {
  const a = readActivity(eid) ?? { total: 0, lastBeatAt: 0, items: {} };
  const gap = (now - a.lastBeatAt) / 1000;
  const add = first || a.lastBeatAt === 0 || gap > BEAT_CAP_S ? 0 : Math.round(gap * 10) / 10;
  const item = a.items[itemId] ?? { total: 0, steps: {} };
  item.total = Math.round((item.total + add) * 10) / 10;
  if (stepId) item.steps[stepId] = Math.round(((item.steps[stepId] ?? 0) + add) * 10) / 10;
  a.items[itemId] = item;
  a.total = Math.round((a.total + add) * 10) / 10;
  // a pause (or the very first beat) closes the open period and starts a new one; a reload inside a period does not split it
  if (!a.open || a.lastBeatAt === 0 || gap > BEAT_CAP_S) {
    if (a.open) appendPeriod(eid, a.open.start, a.open.end, a.open.kinds);
    a.open = { start: now, end: now, kinds: emptyKinds() };
  }
  const open = a.open!;
  if (add > 0) {
    const kind = kindOf(loadCourse(getProgress(eid)!.courseId), itemId, stepId);
    open.kinds[kind] = Math.round((open.kinds[kind] + add) * 10) / 10;
  }
  open.end = now;
  a.lastBeatAt = now;
  fs.writeFileSync(file(eid, 'activity.json'), JSON.stringify(a));
}

/* ---- Week review: written once per lesson; drill grades are practice only and live apart from the real grades ---- */

export type Drill = { id: string; weak: string; task: string; rubric: RubricItem[] };
export type WeekReview = { at: string; summary: string; recommendations: { weak: string; todo: string; stepId: string }[];
                           drills: Drill[]; previous?: Drill[] };    // previous: the drills of earlier sets ("New drills" replaces the current ones)
// a graded drill answer. Never in attempts.jsonl: grades, gates, certificates, insights and team stats read only that file.
export type DrillGrade = { type: 'drill'; itemId: string; drillId: string; threadId: string; total: number; items: GradedItem[]; feedback: string; at: string };

const weekFile = (eid: string) => path.join(enrollmentDir(eid), 'week-reviews.json');

export function readWeekReviews(eid: string): Record<string, WeekReview> {
  return fs.existsSync(weekFile(eid)) ? JSON.parse(fs.readFileSync(weekFile(eid), 'utf8')) : {};
}

export function saveWeekReview(eid: string, itemId: string, r: WeekReview): void {
  const all = readWeekReviews(eid);
  all[itemId] = r;
  fs.writeFileSync(file(eid, 'week-reviews.json'), JSON.stringify(all, null, 2));
}

export function appendDrill(eid: string, g: DrillGrade): void {
  fs.appendFileSync(file(eid, 'drills.jsonl'), JSON.stringify(g) + '\n');
}

export function readDrills(eid: string): DrillGrade[] {
  return readJsonl<DrillGrade>(path.join(enrollmentDir(eid), 'drills.jsonl'));
}
