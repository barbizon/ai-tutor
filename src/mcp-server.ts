import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { CAUSES } from './enrollment.ts';
import * as tools from './tools.ts';
import type { ToolResult } from './tools.ts';

const enrollmentId = process.env.ENROLLMENT_ID;
if (!enrollmentId) throw new Error('ENROLLMENT_ID is required');

const threadId = process.env.THREAD_ID;       // set while the tutor runs inside a step's thread

// TUTOR_TOOLS limits which tools are registered (every registered definition is paid for in the prompt); unset means all
const enabled = process.env.TUTOR_TOOLS ? new Set(process.env.TUTOR_TOOLS.split(',')) : null;
const on = (name: string) => !enabled || enabled.has(name);

const server = new McpServer({ name: 'tutor', version: '1.0.0' });

const rubricItems = z.array(z.object({ name: z.string(), max: z.number() }));
const gradeItems = z.array(z.object({
  name: z.string(),
  deductions: z.array(z.object({ reason: z.string(), points: z.number() })),
}));

function reply(r: ToolResult) {
  return { content: [{ type: 'text' as const, text: r.text }], isError: !r.ok };
}

if (on('publish_rubric')) server.registerTool('publish_rubric', {
  description: 'Publish the rubric (items sum to 100) BEFORE a graded exercise. Returns the assessment id.',
  inputSchema: {
    gate_id: z.string().describe('lesson or exam id this exercise belongs to'),
    kind: z.enum(['practice', 'assessment']),
    scenario: z.string().describe('one-line description of the scenario'),
    items: rubricItems,
  },
}, (a) => reply(tools.publishRubric(enrollmentId, { gateId: a.gate_id, kind: a.kind, scenario: a.scenario, items: a.items })));

if (on('record_grade')) server.registerTool('record_grade', {
  description: 'Record the grade after the learner answered. List the deductions per rubric item; the app computes totals.',
  inputSchema: {
    assessment_id: z.string(), items: gradeItems,
    critical: z.boolean().describe('a critical misconception was shown'),
    feedback: z.string(),
  },
}, (a) => reply(tools.recordGrade(enrollmentId, { assessmentId: a.assessment_id, items: a.items, critical: a.critical, feedback: a.feedback })));

if (on('correct_grade')) server.registerTool('correct_grade', {
  description: 'Correct an existing grade after the learner challenged it. The original is kept.',
  inputSchema: {
    assessment_id: z.string(), items: gradeItems, critical: z.boolean(), reason: z.string(),
  },
}, (a) => reply(tools.correctGrade(enrollmentId, { assessmentId: a.assessment_id, items: a.items, critical: a.critical, reason: a.reason })));

if (on('record_drill_grade')) server.registerTool('record_drill_grade', {
  description: 'Record the grade of a practice drill after the learner answered. List the deductions per rubric item of the drill; the app computes the total. Practice only: no real grade changes.',
  inputSchema: { items: gradeItems, feedback: z.string() },
}, (a) => reply(tools.recordDrillGrade(enrollmentId, { items: a.items, feedback: a.feedback }, threadId)));

if (on('advance')) server.registerTool('advance', {
  description: 'Move to the next lesson id (or "completed"), or back to an earlier one. The app refuses if a gate is not passed. recap: 2-3 short lines about the lesson you are leaving: what the learner showed they know, and what stayed weak. It is stored only when the move succeeds.',
  inputSchema: { to: z.string(), recap: z.string().describe('2-3 short lines: what the learner showed, what stayed weak') },
}, (a) => reply(tools.advance(enrollmentId, a)));

if (on('save_checkpoint')) server.registerTool('save_checkpoint', {
  description: 'Save the resume checkpoint at the end of a sitting. Short text fields only.',
  inputSchema: { summary: z.string(), strengths: z.string(), gaps: z.string(), next: z.string() },
}, (a) => reply(tools.saveCheckpoint(enrollmentId, a)));

if (on('note_learner')) server.registerTool('note_learner', {
  description: 'Record one durable observation about how this learner learns.',
  inputSchema: { text: z.string() },
}, (a) => reply(tools.noteLearner(enrollmentId, a)));

if (on('read_course')) server.registerTool('read_course', {
  description: 'Read another file of the course by relative path (for example course.yaml or a lesson file).',
  inputSchema: { path: z.string() },
}, (a) => reply(tools.readCourse(enrollmentId, a)));

if (on('log_correction')) server.registerTool('log_correction', {
  description: 'Log a correction: call once every time you correct the learner or correct yourself, with your honest guess of the cause.',
  inputSchema: {
    concept: z.string(),
    learnerSaid: z.string().describe('short paraphrase of what the learner said'),
    correction: z.string().describe('the correct version, short'),
    cause: z.enum(CAUSES),
  },
}, (a) => reply(tools.logCorrection(enrollmentId, a, threadId)));

if (on('park_question')) server.registerTool('park_question', {
  description: 'Park an off-topic learner question for later: it goes to the learner\'s Later list. Answer it in one line at most, then return to the step.',
  inputSchema: { question: z.string() },
}, (a) => reply(tools.parkQuestion(enrollmentId, a)));

await server.connect(new StdioServerTransport());
