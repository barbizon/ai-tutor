import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { coursesDir, dataDir } from './paths.ts';
import type { Course } from './courses.ts';
import { PortError, checkUpload, readTree, writeTree } from './portable.ts';
import { validateCourse } from './validate.ts';
import { saveEstimate } from './estimates.ts';

const FORMAT = 'ai-tutor-course';

// every text file of the course folder as one downloadable file; a previous/ folder is left out
export function exportCourse(course: Course) {
  return { format: FORMAT, version: 1, id: course.id, files: readTree(course.dir, ['previous']) };
}

// the course id of an uploaded file, after the format and path checks
export function courseIdOf(body: any): string {
  checkUpload(body, FORMAT);
  if (typeof body.id !== 'string' || !/^[\w-]+$/.test(body.id)) throw new PortError('The course id in the file is not valid.');
  return body.id;
}

// Validates the uploaded course in a temp dir and installs it only when it has no errors. An existing course is kept
// under data/replaced-courses first (like a builder publish keeps the old version). The caller has checked who may replace it.
export function installCourse(body: any): { courseId: string } | { errors: string[] } {
  const id = courseIdOf(body);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-upload-'));
  try {
    writeTree(path.join(tmp, id), body.files);
    const { errors } = validateCourse(id, tmp);
    if (errors.length) return { errors };
    const target = path.join(coursesDir(), id);
    if (fs.existsSync(target)) {
      const old = path.join(dataDir(), 'replaced-courses', `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      fs.mkdirSync(path.dirname(old), { recursive: true });
      fs.cpSync(target, old, { recursive: true });
      fs.rmSync(target, { recursive: true, force: true });
    }
    fs.cpSync(path.join(tmp, id), target, { recursive: true });
    saveEstimate(id);
    return { courseId: id };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
