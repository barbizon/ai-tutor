import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import * as tools from './builder-tools.ts';
import type { ToolResult } from './tools.ts';

const bid = process.env.BUILD_ID;
if (!bid) throw new Error('BUILD_ID is required');

const server = new McpServer({ name: 'builder', version: '1.0.0' });

function reply(r: ToolResult) {
  return { content: [{ type: 'text' as const, text: r.text }], isError: !r.ok };
}

const outline = z.object({
  id: z.string(), title: z.string(), description: z.string(), audience: z.string(), category: z.string().describe('the course category; leave empty to use the build category'),
  style: z.enum(['deep', 'practical']), defaultPassMark: z.number(), icon: z.string().describe('one emoji, e.g. ☕'), color: z.string().describe('CSS hex colour, e.g. #4b3fa8'),
  modules: z.array(z.object({
    id: z.string(), title: z.string(), goal: z.string(),
    lessons: z.array(z.object({ id: z.string(), title: z.string(), goal: z.string(), gate: z.boolean() })),
    exam: z.object({ id: z.string(), title: z.string(), rubricSplit: z.record(z.string(), z.number()) }).optional(),
  })),
});

server.registerTool('write_file', {
  description: 'Write (replace) a file of the course folder by relative path, for example course.yaml or modules/01-x/l1.md.',
  inputSchema: { path: z.string(), content: z.string() },
}, (a) => reply(tools.writeFile(bid, a)));

server.registerTool('read_file', {
  description: 'Read a file of the course folder by relative path, or an owner material by its "materials/<file>" path.',
  inputSchema: { path: z.string() },
}, (a) => reply(tools.readFile(bid, a)));

server.registerTool('list_files', {
  description: 'List the files written so far in the course folder.',
  inputSchema: {},
}, () => reply(tools.listFiles(bid)));

server.registerTool('write_notes', {
  description: 'Save research notes for the build (replaces the previous notes). Later writing steps read them.',
  inputSchema: { content: z.string() },
}, (a) => reply(tools.writeNotes(bid, a)));

server.registerTool('validate', {
  description: 'Run the course validator on the course folder. Returns the errors and warnings.',
  inputSchema: {},
}, () => reply(tools.validateDraft(bid)));

server.registerTool('propose_outline', {
  description: 'Propose the course outline for the owner to approve. Calling it again replaces the previous outline.',
  inputSchema: { outline },
}, (a) => reply(tools.proposeOutline(bid, a)));

await server.connect(new StdioServerTransport());
