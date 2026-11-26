import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ROOT, coursesDir } from '../src/paths.ts';
import { loadCourse } from '../src/courses.ts';
import { createEnrollment } from '../src/enrollment.ts';
import { TOOL_NAMES } from '../src/tools.ts';

// tests use fixture courses, never the real ones
process.env.AI_TUTOR_COURSES = path.join(import.meta.dirname, 'fixtures', 'courses');

test('MCP server exposes exactly the tutor tools', async () => {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  process.env.AI_TUTOR_DATA = dataRoot;
  const enrollmentId = createEnrollment(loadCourse('boiled-eggs'), 80, 'claude', 'sonnet').id;
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(ROOT, 'src', 'mcp-server.ts')],
    env: {
      PATH: process.env.PATH ?? '', ENROLLMENT_ID: enrollmentId, AI_TUTOR_COURSES: coursesDir(),
      AI_TUTOR_DATA: dataRoot,
    },
  });
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(transport);
  try {
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map((t) => t.name).sort(), [...TOOL_NAMES].sort());
    const res = await client.callTool({ name: 'read_course', arguments: { path: 'course.yaml' } });
    assert.match(JSON.stringify(res.content), /boiled-eggs/);
  } finally {
    await client.close();
  }
});
