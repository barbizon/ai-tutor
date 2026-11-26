import { ROOT, coursesDir, dataDir } from '../paths.ts';
import { runCli } from './spawn.ts';
import type { EngineEvent, EngineRunner, TurnOptions } from './types.ts';

const toml = (v: string) => JSON.stringify(v);

export function buildCodexArgs(o: TurnOptions): string[] {
  const env = `{ENROLLMENT_ID=${toml(o.enrollmentId)},${o.threadId ? `THREAD_ID=${toml(o.threadId)},` : ''}AI_TUTOR_DATA=${toml(dataDir())},AI_TUTOR_COURSES=${toml(coursesDir())}}`;
  const common = [
    '--json', '--skip-git-repo-check', '-m', o.model,
    '-c', 'sandbox_mode="read-only"',
    '-c', 'mcp_servers.tutor.command="node"',
    '-c', `mcp_servers.tutor.args=[${toml(`${ROOT}/src/mcp-server.ts`)}]`,
    '-c', `mcp_servers.tutor.env=${env}`,
  ];
  // codex has no system-prompt flag: a fresh session gets it in front of the first message
  return o.sessionId
    ? ['exec', 'resume', ...common, o.sessionId, o.message]
    : ['exec', ...common, `${o.systemPrompt}\n\n---\n\n${o.message}`];
}

export function parseCodexLine(line: string): EngineEvent[] {
  let j: any;
  try { j = JSON.parse(line); } catch { return []; }
  if (j.type === 'thread.started') return [{ type: 'session', id: j.thread_id }];
  if (j.type === 'item.completed' && j.item?.type === 'agent_message') return [{ type: 'text', delta: j.item.text }];
  if (j.type === 'item.completed' && j.item?.type === 'mcp_tool_call') return [{ type: 'tool', name: String(j.item.tool) }];
  if (j.type === 'turn.completed') {
    const cached = j.usage?.cached_input_tokens ?? 0;
    return [{ type: 'usage', input: (j.usage?.input_tokens ?? 0) - cached, cached, output: j.usage?.output_tokens ?? 0 }];
  }
  if (j.type === 'turn.failed') return [{ type: 'error', message: String(j.error?.message ?? 'codex turn failed') }];
  if (j.type === 'error') return [{ type: 'error', message: String(j.message ?? 'codex error') }];
  return [];
}

export const runCodex: EngineRunner = async (o) => {
  let sessionId = o.sessionId;
  const ok = await runCli('codex', buildCodexArgs(o), o.cwd, parseCodexLine, (e) => {
    if (e.type === 'session') sessionId = e.id;
    o.onEvent(e);
  }, o.signal);
  return { ok, sessionId };
};
