# Syllabus Player Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans. Steps use `- [ ]`. Read the spec first.

**Goal:** Lessons become ordered written steps played by the app; the AI is called only in bounded threads attached to a step (grade / ask / explain differently / reason comment).

**Architecture:** New `steps` loader + validator; new player state in progress (`stepIndex`) and step results in attempts; new thread runner (fresh small CLI session per thread, resumed within the thread, max 3 learner messages); new player UI replacing the free chat for lessons that have a steps file; old AI-led chat stays as fallback for lessons without one.

**Tech Stack:** unchanged (Node 24 TS, node:test, vanilla JS UI).

**Spec:** `/Users/ilia/Documents/ai-tutor/docs/superpowers/specs/2026-11-26-syllabus-player-design.md` (+ base design `2026-11-26-ai-tutor-platform-design.md`).

## Global Constraints

- Steps file: `<lesson file without .md>.steps.yaml`, same folder as the lesson `.md`.
- Thread limit: `THREAD_MAX_LEARNER_MESSAGES = 3`; follow-up questions after a grade: max 2.
- AI thread context = thread rules + course `tutor.md` + the step (task, variant scenario, rubric, notes) + lesson Key terms + learner notes + known terms. No outline, no other lessons, no history outside the thread.
- No free-form chat for lessons that have steps. Fallback (no steps file) = current behaviour, untouched.
- Keep: grading validation (`computeResult`, pass mark, critical), correction log, gates, runs, bin, insights, stop-on-leave.
- Fake engine for all tests; never touch real `data/`; never kill processes you did not start (user server on 4317).

## Steps schema (exact)

```yaml
steps:
  - id: s1                       # unique within lesson
    type: explain                # explain | example | choice | short | open
    title: Functional vs non-functional   # optional
    term: Functional requirement # optional, explain only; must match a Key term name in the lesson .md
    body: |                      # explain/example: markdown
      ...
  - id: s4
    type: choice
    question: Which is a non-functional requirement?
    options: [{ key: A, text: ... }, { key: B, text: ... }]
    answer: B
    why: ...                     # shown after answering
    reason: false                # true = learner adds a reason; AI comments (ungraded)
  - id: s6
    type: short
    question: 100 arrivals/min, 10 processed/min for 10 min. Backlog?
    accept: [{ number: 900, tolerance: 0 }]   # or { text: "...", } case-insensitive, trimmed
    why: ...
  - id: s9
    type: open
    kind: assessment             # practice | assessment
    gate: true                   # counts for the lesson gate (assessment only)
    task: |                      # must contain Deliverable / Format and size / Format example / Judged on
      ...
    rubric: [{ name: Requirements, max: 40, guidance: ... }, ...]   # sums to 100
    variants: [{ id: v1, scenario: ... }, { id: v2, scenario: ... }]  # >=2 for gated
    notes: |                     # tutor-only: what a strong answer covers, critical misconceptions
      ...
```

## Review Focus

1. Learner leaves mid-thread and returns → thread transcript and step position restored; the thread can continue if under the limit.
2. 4th learner message in a thread → rejected by the server (409-like JSON `{error:'thread-limit'}`), UI shows the closing state; the AI was already instructed to close at message 3.
3. Gated assessment failed twice with 2 variants → third attempt gets an AI-generated variant, logged in corrections as `cause: generated-variant` (add this cause).
4. Pass mark changed mid-lesson → gate re-evaluated with the current mark (existing behaviour) and auto-advance happens only when passed.
5. A known term (from `knows:` notes or a "I know this" button) → its `explain` step is skipped.

---

### Task 1: Steps loader + validator + format doc (backend agent)

**Files:** Create `src/steps.ts`; modify `src/validate.ts`, `docs/course-format.md`; tests `test/steps.test.ts`, extend `test/validate.test.ts`; fixture `test/fixtures/courses/steps-demo/` (one deep course, 1 module, 2 lessons, first lesson with a steps file covering all 5 types, second without).

**Produces:**
```ts
export type Step = ExplainStep | ExampleStep | ChoiceStep | ShortStep | OpenStep; // fields as in schema
export function loadSteps(course: Course, item: Item): Step[] | null;  // null = no steps file (fallback mode)
export function checkShort(step: ShortStep, answer: string): boolean;
```
Validator errors: unknown type, duplicate id, choice answer not among options, rubric not 100, gated open with < 2 variants, `term` not in lesson Key terms, open task missing one of the 4 lines.

- [ ] Tests first (load all types, null when absent, checkShort number tolerance + text case-insensitive, each validator error) → FAIL → implement → PASS + typecheck → commit `feat: lesson steps format, loader and validator`.

### Task 2: Player state + thread runner + API (backend agent)

**Files:** Create `src/player.ts`, `src/threads.ts`; modify `src/enrollment.ts` (progress `stepIndex`, `threads/` dir), `src/tools.ts` + `src/mcp-server.ts` (`park_question`; `log_correction` cause `generated-variant`), `src/server.ts`, `src/prompt.ts` (thread prompt builder), `platform/tutor-rules.md` (new "Threads" section: modes, limits, closing, parking, never leave the step); tests `test/player.test.ts`, `test/threads.test.ts`, extend `test/server.test.ts`.

**Produces (API):**
- `GET /api/enrollments/:eid/player` → `{ mode: 'steps' | 'chat', item, steps: [{ id, type, title?, done, result? }], index, current: Step (tutor-only fields like notes/answer removed until answered), variant?, threads: [{ id, stepId, mode, open, messages }], later: [parked questions], gate: status }`
- `POST .../player/next` → explain/example done; advances index (skips known-term explains).
- `POST .../player/answer` `{ answer }` → choice/short: app checks, stores result, returns `{ correct, why }`; open: app publishes rubric (existing `publishRubric` with the step rubric + variant scenario), stores the answer, starts a **grade** thread (SSE stream like `/turn`).
- `POST .../player/thread` `{ stepId, mode: 'ask'|'explain'|'reason', message }` and `POST .../player/thread/:tid` `{ message }` → SSE; 409 `{error:'thread-limit'}` after 3 learner messages; 409 busy as today.
- `POST .../player/known` `{ term }` → appends `knows:` note, skips that explain step if current.
- Gate passed + last step done → app advances position, writes recap from data (scores, deductions, known terms) to `recaps.jsonl`, resets `stepIndex` to 0.
- Failed gated assessment → next attempt uses the next unused variant; none left → grade thread is asked to write a new scenario first, which is logged (`generated-variant`).
- Thread sessions: fresh CLI session per thread, resumed within it; stop-on-leave aborts the running thread turn (existing stopTurn semantics).
- `GET /api/enrollments/:eid` and the dashboard keep working (stage/scores unchanged); for steps mode the dashboard `stoppedAt` = current step title or question.

- [ ] Tests first for every bullet above + Review Focus 1–5 → FAIL → implement → PASS + typecheck → commit `feat: syllabus player state, bounded AI threads, API`.

### Task 3: Week 1 content (content agent, parallel to Tasks 1–2)

**Files:** Create `courses/ai-native-architect/modules/01-systems-thinking/w01-architecture-fundamentals.steps.yaml`.

Follow the schema exactly. 12–20 steps: an `explain` per Key term (with `term`), worked `example`s, 3–5 `choice`/`short` checks (incl. the handbook capacity arithmetic, e.g. backlog 900 / drain 90 min), 1 `open` practice, and 1 gated `open` assessment with 2 variants (different systems), rubric summing to 100, tutor-only `notes` with strong-answer points and critical misconceptions. Content is learner-neutral, plain words, faithful to the lesson `.md` and the handbook Week 1 material. Commit `feat(course): week 1 written steps`.

### Task 4: Player UI (UI agent, after Tasks 1–3)

**Files:** `public/console-view.js` (or a new `public/player-view.js`), `public/styles.css`.

- Steps mode replaces the chat area: completed steps stacked above (compact, muted), the current step as a card at the bottom: explain/example with **Next**, **I know this** (term explains) and **Explain differently**; choice as option buttons (+ reason box when `reason`); short as one-line input; open as task card + **Write answer** (opens the existing editor with the task as the "Tutor asked" pane).
- Threads render inside their step card, with a remaining-messages hint ("2 replies left"), input only while the thread is open, and a "Back to the lesson" button when closed.
- **Ask the tutor** button on every step card. "Later" list in the sidebar (parked questions).
- Progress: header stepper becomes "Step 5 of 14" within the lesson, plus the existing course bar.
- Chat mode (fallback) unchanged. Choice buttons/markers still work in threads.
- Screenshots 1280/390 of: explain step, choice answered wrong, open step with a grade thread, thread at its limit. Save as `scratchpad/ui/v14-*.png`, check them. Commit `feat: syllabus player UI`.

### Task 5: Docs

- [ ] README + `docs/course-format.md` describe steps files and the player; commit `docs: syllabus player`.
