# Course Builder — Design

Date: 2026-11-26 · Status: approved by owner in conversation ("ok, good" on the flow, then "implement it").
Extends `2026-11-26-ai-tutor-platform-design.md` §6.11 and `2026-11-26-syllabus-player-design.md`.

## 1. Why

Courses are the product; writing one by hand (24 lessons, steps, rubrics, exams) is days of work.
The owner gives a title and a description; the AI asks what it needs, researches, and writes **every**
course file in the format the player runs (`docs/course-format.md`), checked by the validator.
Second use: fill the missing lesson steps of an existing course (weeks 2–24 of ai-native-architect).

Anti-goals: a long interview (the owner described the course already — ask only what changes the
course); a course that fails the validator; a builder that overwrites a published course without the
owner pressing Publish.

## 2. Flow (owner's words: title → description → questions if needed → research → files)

1. **New course**: title + description (+ model). Creates a *build*.
2. **Interview** (chat, one resumed CLI session): the AI asks only missing essentials, 1–2 at a time,
   with `[[choices: …]]` buttons (audience/level, depth style, size, hands-on needs, pass mark). It may
   web-search. It writes research notes to the build (`research.md`). When ready it calls
   `propose_outline`.
3. **Outline approval** — the only stop: the UI shows the outline (modules, lessons with one-line
   goals, exams, style, pass mark). **Approve** or type changes (back to the interview chat, which
   proposes again).
4. **Generate** (app-driven, background): one fresh CLI call per unit, small context each:
   - unit 1 "course": course.yaml, tutor.md, placement.md, every module.md, every exam.md;
   - one unit per lesson: `<lesson>.md` + `<lesson>.steps.yaml`.
   After each unit the app runs the validator on the draft; errors that belong to the unit are sent
   back to the same session to fix (max 2 fix rounds). Progress shows unit by unit.
5. **Review**: validator result (errors / warnings), file list with a viewer, **Fix with AI** (one call
   with all remaining errors), **Publish** (only with 0 errors).
6. **Publish**: the draft folder becomes `courses/<id>`; it appears in All courses.

**Fill missing steps** (existing course): a build whose draft starts as a copy of the course; units =
lessons without a steps file; then the same Review/Publish. Publish replaces the course folder; the
previous folder is kept in the build (`previous/`) for undo by hand.

## 3. Approaches considered

- A. One long AI session writes everything — context grows past 100k tokens on a 24-lesson course,
  slow, expensive, and an error late in the run loses everything.
- **B. Interview session + app-driven generation, one fresh session per unit — CHOSEN.** Each unit
  carries only the format contract, the approved outline, research notes and its own files; units
  can be retried alone; the run can stop and resume.
- C. Generate only skeleton and let the tutor improvise — contradicts the syllabus-player decision.

## 4. Decisions (designer's calls)

- Storage: `data/builds/<buildId>/` with `build.json` (title, description, model, phase, outline,
  units with status, courseId, kind `new|fill-steps`), `messages.jsonl` (interview chat),
  `research.md`, `draft/<courseId>/` (the course being written), `previous/` (fill-steps publish).
- AI tools (MCP server `builder`, only these + built-in `WebSearch`, `WebFetch`): `write_file`,
  `read_file`, `list_files` (all confined to the draft course folder; `research.md` via
  `write_notes`), `validate` (validator on the draft), `propose_outline`.
- Generation keeps running when the owner leaves the page (unlike tutoring); **Stop** pauses after
  aborting the current unit; **Resume** continues with the units not done.
- Claude engine only (Codex has no working model for this account).
- Course id = slug of the title, unique against `courses/` and other builds.
- The outline is YAML-shaped JSON: `{ id, title, description, audience, style, defaultPassMark,
  icon, color, modules: [{ id, title, goal, lessons: [{ id, title, goal, gate }], exam?: { id,
  title, rubricSplit } }] }`.
- Sidebar gets **Course builder** (list of builds: phase, progress, open). All courses cards with
  lessons lacking steps get **Add missing steps (N)**.

## 5. Non-goals (later)

Revising a course from Course insights/correction log; editing a published course via chat;
Codex support for the builder.
