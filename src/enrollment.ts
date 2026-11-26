import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.ts';
import type { Course } from './courses.ts';
import type { Result, RubricItem } from './grading.ts';

export type Engine = 'claude' | 'codex';
export type Progress = { courseId: string; passMark: number; engine: Engine; model: string;
  position: string;                 // item id, or 'completed'
  startedAt: string; lastActivityAt: string;
  binnedAt?: string;                // set while the course sits in the recycle bin
  session: { engine: Engine; id: string; turns: number; passMarkSeen: number } | null;
  tokens: { input: number; output: number } };

export type AttemptRecord =
  | { type: 'rubric'; assessmentId: string; gateId: string; kind: 'practice' | 'assessment'; scenario: string; items: RubricItem[]; at: string }
  | { type: 'grade' | 'correction'; assessmentId: string; result: Result; feedback: string; reason?: string; at: string };

export type Message = { role: 'learner' | 'tutor' | 'system'; text: string; at: string };

export function enrollmentDir(courseId: string): string {
  return path.join(dataDir(), 'enrollments', courseId);
}

function file(courseId: string, name: string): string {
  const dir = enrollmentDir(courseId);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

function readJsonl<T>(p: string): T[] {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
}

export function getProgress(courseId: string): Progress | null {
  const p = path.join(enrollmentDir(courseId), 'progress.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
}

export function saveProgress(p: Progress): void {
  fs.writeFileSync(file(p.courseId, 'progress.json'), JSON.stringify(p, null, 2));
}

export function createEnrollment(course: Course, passMark: number, engine: Engine, model: string): Progress {
  const now = new Date().toISOString();
  const p: Progress = {
    courseId: course.id, passMark, engine, model, position: course.items[0].id,
    startedAt: now, lastActivityAt: now, session: null, tokens: { input: 0, output: 0 },
  };
  saveProgress(p);
  return p;
}

export function deleteEnrollment(courseId: string): void {
  fs.rmSync(enrollmentDir(courseId), { recursive: true, force: true });
}

export function appendAttempt(courseId: string, r: AttemptRecord): void {
  fs.appendFileSync(file(courseId, 'attempts.jsonl'), JSON.stringify(r) + '\n');
}

export function readAttempts(courseId: string): AttemptRecord[] {
  return readJsonl<AttemptRecord>(path.join(enrollmentDir(courseId), 'attempts.jsonl'));
}

export function appendMessage(courseId: string, m: Message): void {
  fs.appendFileSync(file(courseId, 'messages.jsonl'), JSON.stringify(m) + '\n');
}

export function readMessages(courseId: string): Message[] {
  return readJsonl<Message>(path.join(enrollmentDir(courseId), 'messages.jsonl'));
}

export function readNotes(courseId: string): string {
  const p = path.join(enrollmentDir(courseId), 'learner-notes.md');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

export function appendNote(courseId: string, text: string): void {
  fs.appendFileSync(file(courseId, 'learner-notes.md'), `- ${text.trim()}\n`);
}

export function readCheckpoint(courseId: string): string {
  const p = path.join(enrollmentDir(courseId), 'checkpoint.md');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

export function writeCheckpoint(courseId: string, md: string): void {
  fs.writeFileSync(file(courseId, 'checkpoint.md'), md);
  const dir = path.join(enrollmentDir(courseId), 'checkpoints');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, new Date().toISOString().replace(/:/g, '-') + '.md'), md);
}
