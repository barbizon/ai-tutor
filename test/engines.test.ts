import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildClaudeArgs, parseClaudeLine, runClaude } from '../src/engines/claude.ts';
import { buildCodexArgs, parseCodexLine } from '../src/engines/codex.ts';
import { runFake } from '../src/engines/fake.ts';
import type { EngineEvent, TurnOptions } from '../src/engines/types.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

const opts = (over: Partial<TurnOptions> = {}): TurnOptions => ({
  enrollmentId: 'boiled-eggs-1', cwd: '/tmp', systemPrompt: 'SYS', message: 'hello', model: 'sonnet',
  sessionId: null, signal: new AbortController().signal, onEvent: () => {}, ...over,
});

test('claude args isolate the CLI', () => {
  const a = buildClaudeArgs(opts(), 'new-id');
  for (const flag of ['--setting-sources', '--strict-mcp-config', '--tools', '--mcp-config', '--allowedTools']) assert.ok(a.includes(flag));
  assert.equal(a[a.indexOf('--setting-sources') + 1], '');
  assert.equal(a[a.indexOf('--tools') + 1], '');
  assert.ok(!a.includes('--safe-mode') && !a.includes('--bare'));
  assert.equal(a[a.indexOf('--session-id') + 1], 'new-id');
  assert.match(a[a.indexOf('--allowedTools') + 1], /mcp__tutor__record_grade/);
});

test('claude args resume an existing session', () => {
  const a = buildClaudeArgs(opts({ sessionId: 'X' }), 'new-id');
  assert.equal(a[a.indexOf('--resume') + 1], 'X');
  assert.ok(!a.includes('--session-id'));
  assert.ok(a.includes('--system-prompt'));
});

test('parseClaudeLine maps stream events', () => {
  const text = JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } } });
  const tool = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'x' }, { type: 'tool_use', name: 'mcp__tutor__record_grade' }] } });
  const result = JSON.stringify({ type: 'result', is_error: false, usage: { input_tokens: 3, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 7 } });
  const init = JSON.stringify({ type: 'system', subtype: 'init', session_id: 'abc' });
  assert.deepEqual(parseClaudeLine(text), [{ type: 'text', delta: 'Hi' }]);
  assert.deepEqual(parseClaudeLine(tool), [{ type: 'tool', name: 'record_grade' }]);
  assert.deepEqual(parseClaudeLine(result), [{ type: 'usage', input: 103, cached: 1000, output: 7 }]);
  assert.deepEqual(parseClaudeLine(init), [{ type: 'session', id: 'abc' }]);
  assert.deepEqual(parseClaudeLine('not json'), []);
});

test('parseClaudeLine reports an error result', () => {
  const r = parseClaudeLine(JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in', usage: {} }));
  assert.deepEqual(r[1], { type: 'error', message: 'Not logged in' });
});

test('missing claude CLI becomes an error event', async () => {
  const events: EngineEvent[] = [];
  const saved = process.env.PATH;
  process.env.PATH = '/nonexistent';
  try {
    const r = await runClaude(opts({ onEvent: (e) => events.push(e) }));
    assert.equal(r.ok, false);
  } finally {
    process.env.PATH = saved;
  }
  assert.deepEqual(events, [{ type: 'error', message: 'claude CLI not found' }]);
});

test('codex args: system prompt goes in front of a fresh message, resume passes the thread id', () => {
  const fresh = buildCodexArgs(opts({ model: 'm1' }));
  assert.deepEqual(fresh.slice(0, 2), ['exec', '--json']);
  assert.equal(fresh[fresh.indexOf('-m') + 1], 'm1');
  assert.match(fresh.at(-1)!, /^SYS[\s\S]*hello$/);
  assert.ok(fresh.some((x) => x.startsWith('mcp_servers.tutor.args=[')));
  const resumed = buildCodexArgs(opts({ sessionId: 'T1' }));
  assert.deepEqual(resumed.slice(0, 2), ['exec', 'resume']);
  assert.deepEqual(resumed.slice(-2), ['T1', 'hello']);
});

test('parseCodexLine splits cached input from new input', () => {
  const line = '{"type":"turn.completed","usage":{"input_tokens":1200,"cached_input_tokens":1000,"output_tokens":4}}';
  assert.deepEqual(parseCodexLine(line), [{ type: 'usage', input: 200, cached: 1000, output: 4 }]);
});

test('parseCodexLine maps events', () => {
  assert.deepEqual(parseCodexLine('{"type":"thread.started","thread_id":"t1"}'), [{ type: 'session', id: 't1' }]);
  assert.deepEqual(parseCodexLine('{"type":"item.completed","item":{"type":"agent_message","text":"Hello"}}'), [{ type: 'text', delta: 'Hello' }]);
  assert.deepEqual(parseCodexLine('{"type":"item.completed","item":{"type":"mcp_tool_call","server":"tutor","tool":"advance"}}'), [{ type: 'tool', name: 'advance' }]);
  assert.deepEqual(parseCodexLine('{"type":"turn.completed","usage":{"input_tokens":9,"output_tokens":2}}'), [{ type: 'usage', input: 9, cached: 0, output: 2 }]);
  assert.deepEqual(parseCodexLine('{"type":"turn.failed","error":{"message":"model rejected"}}'), [{ type: 'error', message: 'model rejected' }]);
});

test('fake engine streams text, and fails on FAIL', async () => {
  const events: EngineEvent[] = [];
  const ok = await runFake(opts({ message: 'abc', onEvent: (e) => events.push(e) }));
  assert.equal(ok.ok, true);
  assert.equal(events.filter((e) => e.type === 'text').length, 3);
  const bad: EngineEvent[] = [];
  const r = await runFake(opts({ message: 'please FAIL', onEvent: (e) => bad.push(e) }));
  assert.equal(r.ok, false);
  assert.ok(bad.some((e) => e.type === 'error'));
});

test('claude args for the course builder allow only web tools plus the builder MCP tools', () => {
  const a = buildClaudeArgs(opts({
    builtinTools: ['WebSearch', 'WebFetch'],
    mcp: { name: 'builder', script: '/x/builder-mcp.ts', env: { BUILD_ID: 'b-1' }, tools: ['write_file', 'validate'] },
  }), 'new-id');
  assert.equal(a[a.indexOf('--tools') + 1], 'WebSearch,WebFetch');
  assert.equal(a[a.indexOf('--allowedTools') + 1], 'WebSearch,WebFetch,mcp__builder__write_file,mcp__builder__validate');
  const cfg = JSON.parse(a[a.indexOf('--mcp-config') + 1]);
  assert.deepEqual(cfg.mcpServers.builder, { command: 'node', args: ['/x/builder-mcp.ts'], env: { BUILD_ID: 'b-1' } });
  assert.ok(a.includes('--strict-mcp-config') && !a.includes('--bare') && !a.includes('--safe-mode'));
});

test('a builder tool call is reported without its mcp prefix', () => {
  const line = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__builder__write_file' }] } });
  assert.deepEqual(parseClaudeLine(line), [{ type: 'tool', name: 'write_file' }]);
});
