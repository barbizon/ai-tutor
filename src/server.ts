import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './paths.ts';
import { listCourses, loadCourse } from './courses.ts';
import {
  createEnrollment, deleteEnrollment, getProgress, readAttempts, readMessages, saveProgress,
} from './enrollment.ts';
import type { Engine } from './enrollment.ts';
import { effectiveScores, gateStatus, stageOf } from './tools.ts';
import { isBusy, runTurn, stopTurn } from './session.ts';
import { isPass } from './grading.ts';
import { dashboardJson } from './dashboard.ts';

const STATIC: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/util.js': ['util.js', 'text/javascript; charset=utf-8'],
  '/courses-view.js': ['courses-view.js', 'text/javascript; charset=utf-8'],
  '/console-view.js': ['console-view.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
};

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

type Settings = { passMark?: unknown; engine?: unknown; model?: unknown };

function validate(s: Settings): { passMark?: number; engine?: Engine; model?: string } {
  const out: { passMark?: number; engine?: Engine; model?: string } = {};
  if (s.passMark !== undefined) {
    if (!Number.isInteger(s.passMark) || (s.passMark as number) < 1 || (s.passMark as number) > 100) throw new HttpError(400, 'passMark must be an integer 1-100');
    out.passMark = s.passMark as number;
  }
  if (s.engine !== undefined) {
    if (s.engine !== 'claude' && s.engine !== 'codex') throw new HttpError(400, 'engine must be claude or codex');
    out.engine = s.engine;
  }
  if (s.model !== undefined) {
    if (typeof s.model !== 'string' || !s.model.trim()) throw new HttpError(400, 'model is required');
    out.model = s.model.trim();
  }
  return out;
}

function courseOr404(id: string) {
  try { return loadCourse(id); } catch { throw new HttpError(404, 'course not found'); }
}

function listJson() {
  return listCourses().map((c) => {
    const p = getProgress(c.id);
    const gates = p ? gateStatus(c, p, readAttempts(c.id)) : {};
    return {
      id: c.id, title: c.title, description: c.description, audience: c.audience, defaultPassMark: c.defaultPassMark, itemCount: c.items.length,
      style: c.style, icon: c.icon, color: c.color,
      enrollment: p && {
        passMark: p.passMark, engine: p.engine, model: p.model, position: p.position,
        positionTitle: c.items.find((i) => i.id === p.position)?.title ?? null, lastActivityAt: p.lastActivityAt, binnedAt: p.binnedAt ?? null,
        moduleNumber: c.modules.findIndex((m) => m.id === c.items.find((i) => i.id === p.position)?.moduleId) + 1,
        passedGates: Object.values(gates).filter((g) => g === 'passed').length, gatedCount: Object.keys(gates).length,
      },
    };
  });
}

// assessment ids are built as `<gateId>-a<N>` (see publishRubric)
function attemptNumber(assessmentId: string): number {
  return Number(assessmentId.slice(assessmentId.lastIndexOf('-a') + 2));
}

function detailJson(id: string) {
  const course = courseOr404(id);
  const p = getProgress(id);
  const attempts = readAttempts(id);
  return {
    course: {
      id: course.id, title: course.title, icon: course.icon, color: course.color, modules: course.modules,
      items: course.items.map((i) => ({ id: i.id, title: i.title, kind: i.kind, gated: i.gated, moduleId: i.moduleId })),
    },
    enrollment: p,
    gates: p ? gateStatus(course, p, attempts) : {},
    scores: p ? effectiveScores(attempts).map((s) => ({
      assessmentId: s.assessmentId, gateId: s.gateId, attempt: attemptNumber(s.assessmentId), kind: s.kind, total: s.result.total,
      critical: s.result.critical, passed: isPass(s.result, p.passMark),
    })) : [],
    stage: p ? stageOf(course, p, attempts) : null,
    messages: readMessages(id),
  };
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  const parts = url.pathname.split('/').filter(Boolean);          // ['api','courses',id,action?]
  const [, , id, action] = parts;
  if (req.method === 'GET' && parts[1] === 'dashboard' && parts.length === 2) return send(res, 200, dashboardJson());
  if (req.method === 'GET' && parts.length === 2) return send(res, 200, listJson());
  if (req.method === 'GET' && parts.length === 3) return send(res, 200, detailJson(id));

  if (req.method === 'POST' && action === 'enroll') {
    const course = courseOr404(id);
    const s = validate(await readJson(req));
    const engine = s.engine ?? 'claude';
    if (s.passMark === undefined || !s.model) throw new HttpError(400, 'passMark and model are required');
    const p = getProgress(id);
    if (p) saveProgress({ ...p, passMark: s.passMark, engine, model: s.model });
    else createEnrollment(course, s.passMark, engine, s.model);
    return send(res, 200, detailJson(id).enrollment);
  }

  if (req.method === 'PATCH' && action === 'settings') {
    courseOr404(id);
    const p = getProgress(id);
    if (!p) throw new HttpError(404, 'not enrolled');
    const s = validate(await readJson(req));
    saveProgress({ ...p, ...s });
    return send(res, 200, getProgress(id));
  }

  if (req.method === 'POST' && (action === 'bin' || action === 'restore')) {
    courseOr404(id);
    const p = getProgress(id);
    if (!p) throw new HttpError(404, 'not enrolled');
    if (action === 'bin') {
      await stopTurn(id);
      saveProgress({ ...getProgress(id)!, binnedAt: new Date().toISOString() });
    } else {
      const { binnedAt: _, ...rest } = p;
      saveProgress(rest);
    }
    return send(res, 200, getProgress(id));
  }

  if (req.method === 'DELETE' && action === 'enrollment') {
    courseOr404(id);
    if (!getProgress(id)) throw new HttpError(404, 'not enrolled');
    await stopTurn(id);
    deleteEnrollment(id);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'POST' && action === 'stop') {
    courseOr404(id);
    if (!getProgress(id)) throw new HttpError(404, 'not enrolled');
    await stopTurn(id);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'POST' && action === 'turn') {
    courseOr404(id);
    if (!getProgress(id)) throw new HttpError(404, 'not enrolled');
    const { message } = await readJson(req);
    if (message !== null && typeof message !== 'string') throw new HttpError(400, 'message must be a string or null');
    if (isBusy(id)) return send(res, 409, { error: 'busy' });
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    // the learner left: stop the turn instead of letting it finish unseen
    res.on('close', () => { if (!res.writableFinished) void stopTurn(id); });
    const write = (e: unknown) => { if (!res.destroyed) res.write(`data: ${JSON.stringify(e)}\n\n`); };
    try {
      await runTurn(id, message, write);
    } catch (e) {
      write({ type: 'error', message: (e as Error).message });
    }
    write({ type: 'done' });
    res.end();
    return;
  }
  throw new HttpError(404, 'not found');
}

export function createServer(): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      const entry = req.method === 'GET' ? STATIC[url.pathname] : undefined;
      if (!entry) throw new HttpError(404, 'not found');
      res.writeHead(200, { 'content-type': entry[1] });
      res.end(fs.readFileSync(path.join(ROOT, 'public', entry[0])));
    } catch (e) {
      if (res.headersSent) return res.end();
      send(res, e instanceof HttpError ? e.status : 500, { error: (e as Error).message });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4317);
  createServer().listen(port, '127.0.0.1', () => console.log(`AI Tutor on http://127.0.0.1:${port}`));
}
