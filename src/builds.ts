import fs from 'node:fs';
import path from 'node:path';
import { coursesDir, dataDir } from './paths.ts';
import type { Message } from './enrollment.ts';
import { DEFAULT_LANGUAGE } from './languages.ts';
import type { Language } from './languages.ts';

export type BuildPhase = 'interview' | 'outline' | 'generating' | 'stopped' | 'review' | 'published';
export type Unit = { id: string;                 // 'course' or a lesson id
                     status: 'todo' | 'running' | 'done' | 'failed'; errors?: string[] };
export type Outline = { id: string; title: string; description: string; audience: string; category: string; language?: Language; style: 'deep' | 'practical';
  defaultPassMark: number; icon: string; color: string;
  modules: { id: string; title: string; goal: string;
             lessons: { id: string; title: string; goal: string; gate: boolean }[];
             exam?: { id: string; title: string; rubricSplit: Record<string, number> } }[] };
export type BuildComment = { path: string; text: string; at: string };
export type BuildKind = 'new' | 'fill-steps' | 'revise' | 'translate';
// an owner's file of a new-course build; `file` is what the AI reads (the .docx.md copy for a Word file)
export type Material = { name: string; size: number; file: string; problem?: string };
export type Build = { id: string; userId?: string; kind: BuildKind; title: string; description: string; category: string; language: Language; model: string;
  courseId: string; itemId?: string;        // itemId: the lesson a `revise` build rewrites
  sourceCourseId?: string;                  // the course a `translate` build translates
  materials?: Material[]; materialsMode?: 'guide' | 'exact';   // set when a new course is created with files: follow them as strong guidance, or exactly
  phase: BuildPhase; outline: Outline | null; units: Unit[]; session: string | null;
  comments?: BuildComment[]; resolvedComments?: BuildComment[];     // the owner's notes per draft file; resolved once a fix call took them
  createdAt: string; updatedAt: string; usage: { input: number; cached: number; output: number } };

export function buildsDir(): string {
  return path.join(dataDir(), 'builds');
}

export function buildDir(bid: string): string {
  return path.join(buildsDir(), bid);
}

// a "courses root": the draft course lives in <draftRoot>/<courseId>
export function draftRoot(bid: string): string {
  return path.join(buildDir(bid), 'draft');
}

export function createBuild(a: { kind: BuildKind; title: string; description: string; category: string; language?: Language; model: string; courseId?: string; itemId?: string; sourceCourseId?: string; userId?: string; materialsMode?: 'guide' | 'exact' }): Build {
  const now = new Date().toISOString();
  const stamp = now.slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  let id = `b-${stamp}`;
  for (let n = 2; fs.existsSync(buildDir(id)); n++) id = `b-${stamp}-${n}`;
  const b: Build = {
    id, ...(a.userId ? { userId: a.userId } : {}), kind: a.kind, title: a.title, description: a.description, category: a.category, language: a.language ?? DEFAULT_LANGUAGE, model: a.model,
    courseId: a.courseId ?? slugFor(a.title), ...(a.itemId ? { itemId: a.itemId } : {}), ...(a.sourceCourseId ? { sourceCourseId: a.sourceCourseId } : {}), ...(a.materialsMode ? { materialsMode: a.materialsMode, materials: [] } : {}), phase: 'interview', outline: null, units: [], session: null,
    createdAt: now, updatedAt: now, usage: { input: 0, cached: 0, output: 0 },
  };
  saveBuild(b);
  return b;
}

export function getBuild(bid: string): Build | null {
  const p = path.join(buildDir(bid), 'build.json');
  // a build made before languages existed is English
  return fs.existsSync(p) ? { language: DEFAULT_LANGUAGE, ...JSON.parse(fs.readFileSync(p, 'utf8')) } : null;
}

export function saveBuild(b: Build): void {
  b.updatedAt = new Date().toISOString();
  fs.mkdirSync(buildDir(b.id), { recursive: true });
  fs.writeFileSync(path.join(buildDir(b.id), 'build.json'), JSON.stringify(b, null, 2));
}

// newest first
export function listBuilds(): Build[] {
  if (!fs.existsSync(buildsDir())) return [];
  return fs.readdirSync(buildsDir(), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => getBuild(d.name))
    .filter((b): b is Build => b !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

// what the last Fix with AI call changed: the draft files that differ from before it
export type FixChange = { path: string; before: string | null; after: string };
const lastFixFile = (bid: string) => path.join(buildDir(bid), 'last-fix.json');

export function readDraftTexts(bid: string): Map<string, string> {
  const b = getBuild(bid);
  return new Map(draftFiles(bid).map((f) => [f, fs.readFileSync(path.join(draftRoot(bid), b!.courseId, f), 'utf8')]));
}

export function saveLastFix(bid: string, before: Map<string, string>): void {
  const changes: FixChange[] = [...readDraftTexts(bid)].flatMap(([f, after]) =>
    before.get(f) === after ? [] : [{ path: f, before: before.get(f) ?? null, after }]);
  fs.writeFileSync(lastFixFile(bid), JSON.stringify(changes));
}

export function readLastFix(bid: string): FixChange[] {
  return fs.existsSync(lastFixFile(bid)) ? JSON.parse(fs.readFileSync(lastFixFile(bid), 'utf8')) : [];
}

export function appendBuildMessage(bid: string, m: Message): void {
  fs.mkdirSync(buildDir(bid), { recursive: true });
  fs.appendFileSync(path.join(buildDir(bid), 'messages.jsonl'), JSON.stringify(m) + '\n');
}

export function readBuildMessages(bid: string): Message[] {
  const p = path.join(buildDir(bid), 'messages.jsonl');
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Message);
}

// slug of the title, unique against courses/ and the other builds' course ids
export function slugFor(title: string): string {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'course';
  const taken = new Set(listBuilds().map((b) => b.courseId));
  const exists = (id: string) => taken.has(id) || fs.existsSync(path.join(coursesDir(), id));
  let id = base;
  for (let n = 2; exists(id); n++) id = `${base}-${n}`;
  return id;
}

// paths of the draft course folder's files, relative to it, sorted
export function draftFiles(bid: string): string[] {
  const b = getBuild(bid);
  const root = b && path.join(draftRoot(bid), b.courseId);
  if (!root || !fs.existsSync(root)) return [];
  return (fs.readdirSync(root, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .filter((d) => d.isFile())
    .map((d) => path.relative(root, path.join(d.parentPath, d.name)))
    .sort();
}

export function unitsFor(outline: Outline): Unit[] {
  return [{ id: 'course', status: 'todo' },
    ...outline.modules.flatMap((m) => m.lessons.map((l): Unit => ({ id: l.id, status: 'todo' })))];
}

// after a server restart nothing is running: generating builds become stopped, running units go back to todo
export function recoverBuilds(): void {
  for (const b of listBuilds()) {
    if (b.phase !== 'generating') continue;
    b.phase = 'stopped';
    for (const u of b.units) if (u.status === 'running') u.status = 'todo';
    saveBuild(b);
  }
}

// the course is deleted forever: its builds go with it, drafts included
export function deleteBuildsOf(courseId: string): void {
  for (const b of listBuilds()) if (b.courseId === courseId) fs.rmSync(buildDir(b.id), { recursive: true, force: true });
}
