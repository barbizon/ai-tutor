import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir } from './paths.ts';
import { getUser, readJson, writeJson } from './users.ts';

// Learner feedback: one star rating per user per course, and free-text comments on a lesson or step.
export type Rating = { avg: number | null; count: number; mine: number | null };
export type Comment = { id: string; courseId: string; itemId: string; stepId: string | null; userId: string; text: string; createdAt: string };

const ratingsFile = () => path.join(dataDir(), 'ratings.json');
const commentsFile = () => path.join(dataDir(), 'comments.jsonl');

export function setRating(courseId: string, userId: string, stars: number): void {
  const all = readJson<Record<string, Record<string, number>>>(ratingsFile(), {});
  writeJson(ratingsFile(), { ...all, [courseId]: { ...all[courseId], [userId]: stars } });
}

export function ratingOf(courseId: string, userId: string): Rating {
  const byUser = readJson<Record<string, Record<string, number>>>(ratingsFile(), {})[courseId] ?? {};
  const stars = Object.values(byUser);
  const mine = byUser[userId] ?? null;
  const avg = stars.length ? Math.round((stars.reduce((n, s) => n + s, 0) / stars.length) * 10) / 10 : null;
  return { avg, count: stars.length, mine };
}

export function addComment(courseId: string, userId: string, itemId: string, stepId: string | null, text: string): Comment {
  const c: Comment = { id: crypto.randomBytes(5).toString('hex'), courseId, itemId, stepId, userId, text, createdAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(commentsFile()), { recursive: true });
  fs.appendFileSync(commentsFile(), JSON.stringify(c) + '\n');
  return c;
}

// newest first, with the author's name
export function commentsOf(courseId: string) {
  const p = commentsFile();
  const all = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Comment) : [];
  return all.filter((c) => c.courseId === courseId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((c) => ({ ...c, userName: getUser(c.userId)?.name ?? 'Unknown' }));
}

// the course is deleted forever: its ratings and comments go
export function eraseFeedback(courseId: string): void {
  const { [courseId]: _, ...ratings } = readJson<Record<string, Record<string, number>>>(ratingsFile(), {});
  writeJson(ratingsFile(), ratings);
  const p = commentsFile();
  if (!fs.existsSync(p)) return;
  const kept = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).filter((l) => (JSON.parse(l) as Comment).courseId !== courseId);
  fs.writeFileSync(p, kept.map((l) => l + '\n').join(''));
}
