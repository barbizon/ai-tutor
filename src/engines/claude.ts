import crypto from 'node:crypto';
import { ROOT, coursesDir, dataDir } from '../paths.ts';
import { TOOL_NAMES } from '../tools.ts';
import { runCli } from './spawn.ts';
import type { EngineEvent, EngineRunner, TurnOptions } from './types.ts';

export function buildClaudeArgs(o: TurnOptions, newSessionId: string): string[] {
  const tools = o.tools ?? TOOL_NAMES;
  const mcp = o.mcp ?? {
    name: 'tutor', script: `${ROOT}/src/mcp-server.ts`, tools,
    env: { ENROLLMENT_ID: o.enrollmentId, TUTOR_TOOLS: tools.join(','), ...(o.threadId ? { THREAD_ID: o.threadId } : {}), AI_TUTOR_DATA: dataDir(), AI_TUTOR_COURSES: coursesDir() },
  };
  // no tools, no server: an MCP server with zero tools would still cost its instructions
  const mcpConfig = { mcpServers: mcp.tools.length ? { [mcp.name]: { command: 'node', args: [mcp.script], env: mcp.env } } : {} };
  const builtin = o.builtinTools ?? [];
  const readDirs = o.readDirs ?? [];
  return [
    '-p', o.message,
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--setting-sources', '', '--disable-slash-commands', '--strict-mcp-config',
    '--mcp-config', JSON.stringify(mcpConfig),
    '--tools', [...builtin, ...(readDirs.length ? ['Read'] : [])].join(','),
    // a bare `Read` would allow every file; `Read(//abs/path/**)` allows one folder
    '--allowedTools', [...builtin, ...readDirs.map((d) => `Read(/${d}/**)`), ...mcp.tools.map((n) => `mcp__${mcp.name}__${n}`)].join(','),
    '--system-prompt', o.systemPrompt,
    '--model', o.model,
    ...(o.sessionId ? ['--resume', o.sessionId] : ['--session-id', newSessionId]),
  ];
}

export function parseClaudeLine(line: string): EngineEvent[] {
  let j: any;
  try { j = JSON.parse(line); } catch { return []; }
  if (j.type === 'system' && j.subtype === 'init' && j.session_id) return [{ type: 'session', id: j.session_id }];
  if (j.type === 'stream_event') {
    const d = j.event?.delta;
    return j.event?.type === 'content_block_delta' && d?.type === 'text_delta' ? [{ type: 'text', delta: d.text }] : [];
  }
  if (j.type === 'assistant') {
    return (j.message?.content ?? [])
      .filter((b: any) => b.type === 'tool_use')
      .map((b: any) => ({ type: 'tool', name: String(b.name).replace(/^mcp__\w+?__/, '') }));
  }
  if (j.type === 'result') {
    const u = j.usage ?? {};
    // usage sums every API call of the turn; the last iteration's prompt is the real session size
    const last = Array.isArray(u.iterations) ? u.iterations[u.iterations.length - 1] : undefined;
    const usage: EngineEvent = {
      type: 'usage',
      input: u.input_tokens ?? 0,
      written: u.cache_creation_input_tokens ?? 0,
      cached: u.cache_read_input_tokens ?? 0,
      output: u.output_tokens ?? 0,
    };
    if (last) usage.context = (last.input_tokens ?? 0) + (last.cache_creation_input_tokens ?? 0) + (last.cache_read_input_tokens ?? 0);
    const out: EngineEvent[] = [usage];
    if (j.is_error) out.push({ type: 'error', message: String(j.result ?? 'claude reported an error') });
    return out;
  }
  return [];
}

export const runClaude: EngineRunner = async (o) => {
  const newId = crypto.randomUUID();
  const ok = await runCli('claude', buildClaudeArgs(o, newId), o.cwd, parseClaudeLine, o.onEvent, o.signal);
  return { ok, sessionId: o.sessionId ?? newId };
};
