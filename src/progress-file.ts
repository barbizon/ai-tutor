import { enrollmentDir, getProgress, nextRunId, saveProgress } from './enrollment.ts';
import { PortError, checkUpload, readTree, writeTree } from './portable.ts';

const FORMAT = 'ai-tutor-progress';

// the whole run folder (progress, attempts, messages, notes, recaps, threads, checkpoints...) as one downloadable file
export function exportProgress(eid: string) {
  const p = getProgress(eid)!;
  return { format: FORMAT, version: 1, courseId: p.courseId, enrollmentId: eid, files: readTree(enrollmentDir(eid)) };
}

// restores an uploaded run as a new run of `userId`; the file must be of this course
export function importProgress(body: any, courseId: string, userId: string) {
  const files = checkUpload(body, FORMAT);
  if (body.courseId !== courseId) throw new PortError('This progress file is for a different course.');
  let stored;
  try { stored = JSON.parse(files['progress.json']); } catch { throw new PortError('The file has no readable progress.json.'); }
  if (!stored || stored.courseId !== courseId) throw new PortError('This progress file is for a different course.');
  const id = nextRunId(courseId);
  writeTree(enrollmentDir(id), files);
  // a fresh CLI session continues from the checkpoint; the old session id belongs to the other computer
  const { binnedAt: _, ...rest } = { ...stored, id, userId, session: null };
  saveProgress(rest);
  return getProgress(id)!;
}

export const progressFileName = (courseId: string) => `${courseId}-progress-${new Date().toISOString().slice(0, 10)}.json`;
