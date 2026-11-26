# Course Builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner gives a title and a description; the AI interviews briefly, researches, gets one outline approval, then writes and validates every course file; the owner publishes. Also: fill missing lesson steps of an existing course.

**Architecture:** A *build* lives in `data/builds/<bid>/`. Interview = one resumed CLI session (chat, SSE). After outline approval the app runs generation units in the background, each a fresh CLI session with a small context, validating the draft after each unit and sending unit errors back (max 2 fix rounds). An MCP server `builder` gives the AI file tools confined to the draft. Publish moves the draft into `courses/`.

**Tech Stack:** unchanged (Node 24 TS run directly, node:test, `@modelcontextprotocol/sdk`, zod, yaml, vanilla JS UI).

**Spec:** `/Users/ilia/Documents/ai-tutor/docs/superpowers/specs/2026-11-26-course-builder-design.md` (+ `docs/course-format.md`, the authoring contract the AI follows).

## Global Constraints

- Claude engine only for builds. Built-in tools allowed in builder sessions: `WebSearch`, `WebFetch` only (plus `mcp__builder__*`). Same isolation flags as `src/engines/claude.ts` (`--setting-sources ""`, `--strict-mcp-config`, `--disable-slash-commands`; never `--safe-mode`, never `--bare`).
- Every AI file write is confined to `data/builds/<bid>/draft/<courseId>/`; `write_notes` writes only `data/builds/<bid>/research.md`.
- Fix rounds per unit: `BUILD_FIX_ROUNDS = 2`.
- Course id: slug of the title (`a-z0-9-`, max 40 chars), unique against `courses/*` and other builds (append `-2`, `-3`).
- Generation survives leaving the page; interview turns follow the existing stop-on-leave rule.
- Publish only with 0 validator errors. Publish of `new` fails if `courses/<id>` exists. Publish of `fill-steps` moves the old folder to `data/builds/<bid>/previous/<id>` first.
- Fake engine for all tests (`AI_TUTOR_FAKE_ENGINE=1`); never touch real `data/` or `courses/` in tests (use `AI_TUTOR_DATA` / `AI_TUTOR_COURSES` temp dirs); never kill processes you did not start (owner's server on 4317).
- Commit per task, never push.

## Data shapes (exact)

```ts
// src/builds.ts
export type BuildPhase = 'interview' | 'outline' | 'generating' | 'stopped' | 'review' | 'published';
export type Unit = { id: string;                 // 'course' or a lesson id
                     status: 'todo' | 'running' | 'done' | 'failed'; errors?: string[] };
export type Outline = { id: string; title: string; description: string; audience: string; style: 'deep' | 'practical';
  defaultPassMark: number; icon: string; color: string;
  modules: { id: string; title: string; goal: string;
             lessons: { id: string; title: string; goal: string; gate: boolean }[];
             exam?: { id: string; title: string; rubricSplit: Record<string, number> } }[] };
export type Build = { id: string; kind: 'new' | 'fill-steps'; title: string; description: string; model: string;
  courseId: string; phase: BuildPhase; outline: Outline | null; units: Unit[]; session: string | null;
  createdAt: string; updatedAt: string; usage: { input: number; cached: number; output: number } };
```

Build id = `b-<YYYYMMDD-HHmmss>`. Files: `build.json`, `messages.jsonl` (same `Message` shape as enrollments: `{role:'learner'|'tutor'|'system', text, at}` — learner = owner), `research.md`, `draft/<courseId>/…`, `previous/`.

## API (exact)

- `GET  /api/builds` → `Build[]` newest first (with `progress: {done, total}`).
- `POST /api/builds` `{ title, description, model }` → `Build` (phase `interview`), 400 if title/description empty.
- `POST /api/builds/fill-steps` `{ courseId, model }` → `Build` (kind `fill-steps`, phase `generating`, draft = copy of the course, units = lessons without a steps file); generation starts.
- `GET  /api/builds/:bid` → `{ build, messages, files: string[] (draft-relative), validation: {errors, warnings} | null }`.
- `GET  /api/builds/:bid/file?path=…` → `{ path, text }` (draft-confined).
- `POST /api/builds/:bid/turn` `{ message: string | null }` → SSE (same event stream as `/turn`; null = the AI's opening turn). 409 `{error:'busy'}`; 409 `{error:'phase'}` unless phase is `interview` or `outline`.
- `POST /api/builds/:bid/approve` → phase `generating`, units = `course` + one per lesson, generation starts. 409 unless phase `outline`.
- `POST /api/builds/:bid/stop` → aborts current unit (status back to `todo`), phase `stopped`; in `interview` just stops the turn.
- `POST /api/builds/:bid/resume` → phase `generating`, continues with units not `done`.
- `POST /api/builds/:bid/fix` → one fresh call with all validator errors, then re-validate; phase stays `review`. SSE.
- `POST /api/builds/:bid/publish` → 409 `{error:'invalid', errors}` if errors; else moves draft, phase `published`, `{ courseId }`.
- `DELETE /api/builds/:bid` → stops it and removes the build folder (not a published course).
- `GET /api/courses` items gain `missingSteps: number` (lessons without a steps file).

## Review Focus

1. Owner leaves during generation and returns → progress continues server-side; UI polls `GET /api/builds/:bid` every 3 s while `generating` and shows unit statuses.
2. Server restarts mid-generation → on start, builds in `generating` are set to `stopped` with `running` units back to `todo` (Resume continues).
3. AI tries `write_file` with `../` or an absolute path → tool error, nothing written outside the draft.
4. A unit still has errors after 2 fix rounds → unit `failed` with its errors, generation continues with the next unit; review shows them; **Fix with AI** retries.
5. Owner asks for changes after the outline → chat continues in the same session; a new `propose_outline` replaces the outline; phase back to `outline`.

---

### Task 1: Builds store, draft-aware loader/validator, builder MCP tools

**Files:**
- Create: `src/builds.ts`, `src/builder-tools.ts`, `src/builder-mcp.ts`
- Modify: `src/courses.ts` (`loadCourse(id, root = coursesDir())`, `listCourses` unchanged), `src/validate.ts` (`validateCourse(id, root?)`)
- Test: `test/builds.test.ts`, `test/builder-tools.test.ts`, extend `test/validate.test.ts`

**Interfaces — produces:**
```ts
// builds.ts
export function buildsDir(): string;                          // <dataDir>/builds
export function buildDir(bid: string): string;
export function draftRoot(bid: string): string;               // <buildDir>/draft  (a "courses root")
export function createBuild(a: { kind: 'new' | 'fill-steps'; title: string; description: string; model: string; courseId?: string }): Build;
export function getBuild(bid: string): Build | null;
export function saveBuild(b: Build): void;                    // sets updatedAt
export function listBuilds(): Build[];
export function appendBuildMessage(bid: string, m: Message): void;
export function readBuildMessages(bid: string): Message[];
export function slugFor(title: string): string;               // unique vs courses/ and builds
export function draftFiles(bid: string): string[];            // relative to draft/<courseId>, sorted
export function unitsFor(outline: Outline): Unit[];           // 'course' + lesson ids in order
export function recoverBuilds(): void;                        // Review Focus 2
// builder-tools.ts  (all return ToolResult {ok, text} like tools.ts)
export function writeFile(bid: string, a: { path: string; content: string }): ToolResult;
export function readFile(bid: string, a: { path: string }): ToolResult;
export function listFiles(bid: string): ToolResult;
export function writeNotes(bid: string, a: { content: string }): ToolResult;   // replaces research.md
export function validateDraft(bid: string): ToolResult;       // text = "N error(s)…" + lines
export function proposeOutline(bid: string, a: { outline: Outline }): ToolResult; // checks ids unique, rubricSplit sums 100, ≥1 lesson; sets phase 'outline'
export const BUILDER_TOOL_NAMES: string[]; // ['write_file','read_file','list_files','write_notes','validate','propose_outline']
```
`builder-mcp.ts`: stdio MCP server like `mcp-server.ts`, env `BUILD_ID`, registers the six tools with zod schemas (outline schema mirrors `Outline`).

- [ ] Tests first: create/get/list builds; slug uniqueness (`"AI Native!"` → `ai-native`, then `ai-native-2` when a course or build has it); `writeFile` rejects `../x`, `/etc/x`, writes nested paths; `readFile`/`listFiles`; `proposeOutline` rejects duplicate ids and a rubricSplit of 90, accepts a valid one and sets phase `outline`; `validateDraft` on a copied `steps-demo` fixture = 0 errors; `validateCourse(id, root)` reads from `root`; `recoverBuilds` turns `generating`/`running` into `stopped`/`todo`.
- [ ] Run `npm test` → new tests FAIL → implement → PASS; `npm run typecheck` clean.
- [ ] Commit `feat(builder): builds store, draft validator, builder tools`.

### Task 2: Builder engine calls, prompts, generation runner, API

**Files:**
- Create: `src/builder.ts`, `platform/builder-rules.md`
- Modify: `src/engines/types.ts` (TurnOptions gains optional `mcp?: { name: string; script: string; env: Record<string,string>; tools: string[] }` and `builtinTools?: string[]`; absent = today's tutor behaviour), `src/engines/claude.ts` (use them: `--tools "WebSearch,WebFetch"`, allowedTools = builtin + `mcp__<name>__*` names), `src/engines/fake.ts` (builder fake, below), `src/server.ts` (routes above, `missingSteps`, call `recoverBuilds()` at start), `src/dashboard.ts` or the courses list JSON for `missingSteps`
- Test: `test/builder.test.ts`, extend `test/server.test.ts`, `test/engines.test.ts` (args for builder options)

**Interfaces — produces:**
```ts
// builder.ts
export function interviewTurn(bid: string, text: string | null, onEvent: (e: EngineEvent) => void): Promise<void>;  // runGuarded(bid,…)
export function startGeneration(bid: string): void;          // fire-and-forget loop over units; uses runGuarded(bid,…) per unit
export function stopBuild(bid: string): Promise<void>;
export function fixAll(bid: string, onEvent: (e: EngineEvent) => void): Promise<void>;
export function publishBuild(bid: string): { courseId: string } | { errors: string[] };
export function startFillSteps(courseId: string, model: string): Build;
export function buildSystemPrompt(b: Build, mode: 'interview' | 'unit' | 'fix', unitId?: string): string;
```
Prompts (`platform/builder-rules.md` holds the shared rules; `buildSystemPrompt` assembles):
- **interview**: rules + title + description + "ask only what changes the course, 1–2 questions per message with `[[choices: …]]`; research with WebSearch when the domain needs current facts and save findings with `write_notes`; then call `propose_outline` and summarise it in ≤8 lines". Owner messages are the `learner` role.
- **unit `course`**: rules + full `docs/course-format.md` + outline JSON + research.md → write course.yaml (from the outline exactly), tutor.md, placement.md (deep style), each module.md, each exam.md; then call `validate`.
- **unit `<lessonId>`**: rules + `docs/course-format.md` + outline JSON + research.md + the lesson's module goal + names and Key terms of earlier lessons (read from draft files, so terms are not re-taught) → write `<lesson>.md` and `<lesson>.steps.yaml` at the path in course.yaml; then `validate`.
- **fix**: rules + format doc + the error list → read and fix files, then `validate`.
- The weeks-1 file pair `courses/ai-native-architect/modules/01-systems-thinking/w01-architecture-fundamentals.{md,steps.yaml}` is referenced in the rules as the quality example (the AI may `read_file` it only via a path the app passes in the prompt as text: include it inline in the unit prompt for lessons, cached).

Unit loop: for each unit not `done`: status `running` → call engine (fresh session, message "Write unit <id> now.") → `validateCourse(courseId, draftRoot)` → errors whose text starts with `<unitId>:` (or, for `course`, errors not starting with any lesson id) → if any and rounds left, resume the same session with "Fix these errors: …" → `done` or `failed` with errors. After the last unit: phase `review`. Usage is added to `build.usage`. Stop aborts and sets phase `stopped`.

Fake engine builder mode (system prompt starts with `# Course builder`): interview → if the message contains `OUTLINE` call `proposeOutline` with a 1-module, 2-lesson outline (ids `l1`, `l2`, exam `x1` split `{a:50,b:50}`) and reply with choices; otherwise reply asking a question with `[[choices: Short | Long]]`. Unit → write minimal valid files for that unit (practical style so lessons need no deep sections; lesson l1 gets a 2-step steps file) using `builder-tools` directly; message containing `BADUNIT` in the build description makes lesson `l2` write a steps file with a choice whose answer is not an option (to exercise fix rounds → `failed`).

- [ ] Tests first: claude args for builder options include `--tools WebSearch,WebFetch` and `mcp__builder__write_file`; interview turn streams and stores messages; `OUTLINE` → phase `outline`; approve → generation runs to `review` with 0 errors; publish → `courses/<id>` exists and `GET /api/courses` lists it; publish with errors → 409; `BADUNIT` → l2 `failed` after 2 fix rounds, phase `review`; stop mid-generation → `stopped`, resume → `review`; fill-steps on a copy of `steps-demo` (lesson 2 has no steps) → units = [lesson 2] → publish replaces and keeps `previous/`; path traversal on `/file`; `missingSteps` on `/api/courses`.
- [ ] `npm test` FAIL → implement → PASS; typecheck clean.
- [ ] Commit `feat(builder): interview, generation runner and API`.

### Task 3: Builder UI

**Files:** Create `public/builder-view.js`; modify `public/index.html` (script tag), `public/app.js` (routes `#/builder`, `#/builder/<bid>`), `public/courses-view.js` (sidebar link **Course builder** with an icon; All courses card action **Add missing steps (N)** when `missingSteps > 0`), `src/server.ts` STATIC whitelist, `public/styles.css`.

- `#/builder`: **New course** form (title, description textarea, model select like the enroll dialog) + list of builds (title, phase chip, `done/total` bar, updated time, Open, Delete with confirm).
- `#/builder/<bid>`, by phase:
  - `interview` / `outline`: chat like the console (reuse `lineEl`, `splitChoices`, choice buttons, multi-line input with Enter sends / Shift+Enter newline, SSE reader). First open with no messages sends `message: null`. When an outline exists, an **Outline card** above the input: modules → lessons (title + goal), exams with split, style, pass mark; buttons **Approve and generate** and the hint "or type what to change".
  - `generating` / `stopped`: unit list with status icons (todo ◦, running spinner, done ✓, failed ✕ + errors), progress bar, token usage, **Stop** / **Resume**. Poll every 3 s while `generating`.
  - `review`: validator summary (errors red, warnings muted), file tree (click → read-only viewer with markdown for `.md`, `<pre>` for yaml), **Fix with AI** (SSE, shows the stream), **Publish** (disabled with errors). After publish: link to the course in All courses.
- Leaving the builder page stops an interview turn (`POST /stop` only when phase is `interview`/`outline`), never generation.
- Screenshots 1280 + 390 of: new course form, interview with choices, outline card, generating, review. Save to the scratchpad `ui/v17-*.png`, check them.
- [ ] Commit `feat(builder): course builder UI`.

### Task 4: Docs

- [ ] README + `docs/course-format.md` intro: the builder writes to this contract; how to run it. Commit `docs: course builder`.
