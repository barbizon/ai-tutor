# AI Tutor Platform — Design (v1, local)

Date: 2026-11-26 · Status: draft for approval

## 1. Intent

A platform that runs ready-made courses with an AI tutor. The reference is
`~/Downloads/AI_Native_Architect_Mastery_Handbook_v2 (1).md`: one markdown file
that holds a curriculum, the tutor's operating rules, and the learner's progress.
Today the learner uploads it into a fresh ChatGPT/Claude chat, the AI teaches
(info → explanation → questions → exercises → grading → remediation → retest →
decide when to advance), and the learner copies the checkpoint back by hand.

The platform replaces that manual loop. The learner opens a course, the AI tutor
takes them through it, and the platform keeps the record.

Example learner: someone starting a business who wants to learn how AI helps,
from daily conversations up to running an app in the cloud. First real use: the
owner (Ilia) running the system-engineering course above.

## 2. Goals, non-goals, anti-goals

Goals (v1)
- Run a ready course end to end in one terminal-style browser screen.
- AI tutor teaches, exercises, grades, remediates, retests and decides when to
  move forward — following the handbook's rules.
- Loop exercises until the score reaches the learner's pass mark (learner-set,
  course default e.g. 95) with no critical misconception.
- Progress, scores and the resume checkpoint saved automatically; close the
  browser, come back, continue at the exact pending exercise.
- Course creator: an AI interview that writes a new course in the platform's
  format (secondary to the runner; built after it).
- Easy tuning: course and rule files readable/editable by hand; a view of what
  the tutor saw and why it graded as it did.

Non-goals (v1)
- Multiple users, login, accounts, payments, sharing — v1 is single-user, local.
- Cloud hosting (that is v2).
- A real interactive shell for the learner (see §6.6).

Anti-goals (a failure even if it "works")
- The tutor advances because time passed or the learner asked, without passing
  the gate.
- Grades whose points don't add up, rubrics invented after the answer, or the
  answer revealed before the attempt.
- Progress lost because the AI forgot to save.
- Rigid quiz-app feel: the learner must be able to ask "why", argue a grade,
  and get a reasoned reply, like in ChatGPT.

## 3. Constraints

- Runs locally on macOS (M3, 16 GB).
- AI = the owner's existing subscriptions through locally installed CLIs:
  `claude` (Claude Code) and `codex`. No API keys in v1. Claude is the default;
  Codex is a switchable alternative to compare during tuning.
- Docker is available locally for courses that need hands-on environments.
- Long courses exceed any single AI context: every session must be resumable
  from files alone (exactly what the handbook's fresh-chat starter does).

## 4. Approaches considered

- **A. AI manages everything** (ChatGPT-style): hand the AI course + rules, it
  runs the session and writes progress itself. Fastest; but the handbook's own
  history shows the risks — grading arithmetic and missed credit needed
  correction, checkpoint kept by hand; AI may drift, advance early, forget saves.
- **B. App manages everything**: app runs a fixed state machine and asks the AI
  for narrow jobs ("grade this against this rubric"). Most reliable; rigid, loses
  free conversation and grade challenges.
- **C. AI teaches, app keeps the record — CHOSEN.** Conversation is free. Every
  state change (publish rubric, record grade, correct a grade, advance, save
  checkpoint, note about the learner) goes through platform tools that the app
  validates. Keeps the ChatGPT feel; guards the failure modes in code.

## 5. Concepts

- **Course** — ready content, authored once, read-only while running.
- **Platform rules** — tutor behaviour common to all courses (the generic parts
  of the handbook: lesson method, grading fairness, gates, continuity). One
  editable file, shared by every course.
- **Enrollment** — one learner in one course: position, attempts, scores, pass
  mark, learner notes, checkpoint, transcripts.
- **Session** — one sitting. Starts fresh from files, ends with a checkpoint.

## 6. Design

### 6.1 Architecture

```
Browser (terminal-look chat + side panel)
   │  HTTP + WebSocket/SSE (streamed tutor output)
Local server (Node/TypeScript)
   ├─ Course loader / validator
   ├─ Enrollment store (files)
   ├─ Tutor tools (MCP server): validation + persistence
   ├─ Prompt builder (rules + course + enrollment state)
   └─ AI engine adapter ── spawns `claude` or `codex` CLI per turn
                              (with MCP config pointing at Tutor tools,
                               tools restricted; Docker allowed only if the
                               course declares it)
```

The adapter interface (start session, send turn, stream output, resume) is the
seam where v2 plugs in an API-backed engine.

### 6.2 Course format (folder of markdown + one manifest)

```
courses/<course-id>/
  course.yaml        id, title, audience, default pass mark, modules →
                     lessons (ids, titles), exam ids, needs_docker
  tutor.md           persona and course-specific tutor rules
  placement.md       baseline diagnostic + intake questions
  modules/<NN>-<slug>/
    module.md        outcomes; module exam + its rubric
    <lesson>.md      learn / practice / evidence + rubric for its exercise
  templates/*.md     e.g. ADR, design-review checklist, reflection
  env/ (optional)    docker-compose / Dockerfiles for hands-on exercises
```

**Lesson files may be outlines.** As in the handbook (Weeks 3–24 are 2–3 lines
each), a lesson can be just learn / practice / evidence; the tutor improvises
explanations, worked examples and scenarios from it at runtime — this is how the
handbook was taught in ChatGPT. Richer lesson files are allowed, not required.

**Gates.** A gate is any assessment declared in the course: a lesson exercise
or a module exam. `course.yaml` lists gates with an id, the lesson(s) it covers
(one, several for a combined assessment, or "all so far" for a cumulative one),
and an optional fixed rubric split (e.g. module exams: concepts 20 / design 45 /
risks 20 / defense 15). An enrollment can additionally hold **learner-specific
gates** that are not in the syllabus (e.g. the owner's "retrain Weeks 1–2, then a
combined assessment, each ≥ 95"); the tutor adds them via a tool, and they block
advancing the same way.

**Rubrics.** Where the course fixes a rubric split, the published rubric must
use it. Otherwise the tutor authors the rubric at runtime for its scenario
(as in the handbook). Each retest is a **new assessment** (new scenario, new
rubric, new id) linked to the same gate; scores of different assessments are
never merged.

Model answers / technical remediation notes may live in the course as
tutor-only material and are never shown before an attempt.

**Import:** the reference handbook must be importable — an AI-assisted import
splits it into this format and moves its learning record (sections 2–4) into an
enrollment, so the owner continues from "Week 2 Exercise 4 Round 3".
Historical scores (graded under the old 80 rule, no stored rubric) are stored as
read-only **legacy attempts**: shown in history, exempt from the
rubric-first rule, never counted toward a gate. The AI proposes the resume point
and the learner-specific gates from the handbook prose; the owner confirms them
on an import review screen before the first session.

### 6.3 Platform rules (`platform/tutor-rules.md`, editable)

Distilled from the handbook, applied to every course:
- New learner → placement + intake; returning learner → resume checkpoint, no
  placement.
- Lesson loop: outcome → one concept → worked example → novel problem → wait →
  grade → remediate → retest with a different scenario. One question at a time.
- Grading fairness: publish rubric first; withhold solutions; score /100 with
  every deduction; no double penalty; credit concepts anywhere in the answer;
  accept equivalent designs/terms; ask before a consequential deduction on an
  ambiguous answer; learner may challenge; corrections recorded openly.
- Separate guided practice from independent assessment; only independent
  assessment counts for gates.
- Gates: score ≥ pass mark and no critical misconception; never advance by time;
  cumulative retrieval at later gates.
- End of session: checkpoint (date, topic, scores, strengths, gaps, corrections,
  pending question, next gate).

### 6.4 Tutor tools (what the app enforces)

| Tool | App checks |
|---|---|
| `publish_rubric(gate_id, items[{name,max}], kind: practice\|assessment, scenario)` | items sum to 100; matches the gate's fixed split if it has one; returns a new assessment id |
| `record_grade(assessment_id, items[{name,earned,deductions[{reason,points}]}], critical_misconception, feedback)` | rubric was published first; at least one learner message arrived after publishing (the graded answer is linked to the attempt); item names match; earned = max − deductions; total recomputed by app |
| `add_gate(id, covers, reason)` | adds a learner-specific gate to the enrollment |
| `correct_grade(attempt_id, new items, reason)` | keeps original, appends correction with reason |
| `advance(to_lesson_id)` | last independent assessment of the gate passed (≥ pass mark, no critical); else rejected with reason |
| `save_checkpoint(text fields)` | always accepted; app also auto-saves position + transcript every turn |
| `note_learner(text)` | appends to learner notes (the handbook's §2 "instructor behaviour learned from this learner") |

A rejected call returns the reason to the AI so it can explain to the learner.

Limit, accepted: `kind` (practice vs assessment) and `critical_misconception`
are the tutor's judgement; the app records them but cannot verify them. The
tuning view shows them per attempt so the owner can spot mislabels.

### 6.5 Session flow

1. Learner opens course → app builds the session prompt: platform rules +
   `tutor.md` + course outline + current lesson file + enrollment (position,
   recent attempts, learner notes, last checkpoint).
2. Each learner message → one CLI turn (resuming the CLI session while it is
   fresh); tutor output streams to the browser; tool calls update the record.
3. When context gets long, or on a new sitting, start a fresh CLI session from
   step 1 — files are the memory, the CLI session is disposable.
4. Ending a session (button or idle) → tutor is asked to `save_checkpoint`.

### 6.6 Exercises and Docker (owner's call: chat-only for the learner)

The learner always types into the same terminal-look chat. Default exercises are
written answers (as in the handbook). If a course declares `needs_docker`, the
tutor may run `docker` / `docker compose` against the course's `env/` and show
output; the learner does not get a raw shell in v1.

### 6.7 Learner settings

Per enrollment: pass mark (default from course), AI engine (claude/codex).

### 6.8 Storage (plain files, readable for tuning)

```
data/enrollments/<course-id>/
  progress.json      position, phase, settings
  attempts.jsonl     every published rubric, grade, correction
  learner-notes.md
  checkpoint.md      latest; history in checkpoints/
  transcripts/<session>.jsonl   messages + tool calls + engine raw events
```

### 6.9 UI

- Main: terminal-look chat (monospace, streaming, markdown + Mermaid render).
- Side panel: course map with current position and pass/fail per gate; latest
  scores with rubric breakdown; pass-mark setting; engine switch.
- Tuning view: per turn, the prompt the tutor got and the tool calls it made.

### 6.10 Token economy (owner requirement: dynamic, but as few tokens as possible)

The AI only does what needs judgement (teaching, scenarios, grading
reasoning, deciding to advance). Everything mechanical is app code.

- **Isolated CLI.** Run the CLI without the owner's global setup: no user
  CLAUDE.md / memory / skills / other MCP servers / unused built-in tools. Only
  the tutor tools (+ Bash restricted to `docker` when the course needs it).
  Otherwise every session silently pays thousands of tokens for unrelated
  context.
- **Small, stable prompt.** Session prompt = short platform rules + `tutor.md`
  + course outline (titles only) + the current lesson file + a compact state
  digest (position, open gates, last 2–3 attempts summarised, learner notes).
  Never the whole course, never past transcripts. Stable parts first so the
  provider's prompt cache is reused across turns.
- **Lesson files on demand.** The tutor gets other lesson/template files via a
  `read_course(path)` tool only when it needs them (e.g. cumulative retrieval).
- **App does the bookkeeping.** Totals, deductions arithmetic, pass/fail,
  gate checks and the checkpoint document are computed and written by the app
  from structured tool data; the AI contributes only short text fields
  (strengths, gaps, next question). No AI turn spent "writing the checkpoint".
- **Resume within a sitting, fresh across sittings.** Resume the CLI session
  while it is short; when it grows past a threshold or a new sitting starts,
  start fresh from the digest instead of carrying the transcript.
- **Model per role (setting).** E.g. stronger model for grading and assessment
  design, cheaper model for explanations and small talk. Default: one model.
- **Token meter.** UI shows tokens per turn and per session (from CLI usage
  output) so tuning can target the expensive parts.

### 6.11 Course creator (after the runner works)

A second mode in the same chat. The author only explains what the course is;
the AI interviews them (audience, outcomes, depth/style, hands-on needs, pass
mark) and generates EVERY resource itself: course.yaml, tutor persona and
course-specific instructions, placement, modules, lessons (key terms, learn,
practice with deliverable/format/example/judging, evidence, rubric guidance,
tutor notes), exams with rubric splits, templates, and env/ for hands-on work.
Re-running the creator on an existing course edits it.

Prerequisites already in place for it:
- **Course format spec** (`docs/course-format.md`): every file and section, what
  it must contain, with examples — the builder's authoring contract.
- **Validator** (`npm run validate-course <id>`): structure, required sections,
  rubric splits sum to 100, every key term used by a task is taught in that
  lesson or earlier. The builder runs it on its own output and fixes errors.
- **Correction log + Course insights** (§6.12): evidence for improving a
  generated course after real runs; the builder can read it when revising.

### 6.12 Guidance and correction log

- Tutor guides by default (explain, walk through, give the next step); it asks
  the learner to answer or correct only at real decision points and at the
  lesson's closing gate.
- Every correction is logged via `log_correction` (lesson, concept, what the
  learner said, correct version, cause: unclear-material | missing-prerequisite
  | misconception | slip | tutor-error); grade corrections are logged too.
- "Course insights" page aggregates corrections across all runs of a course,
  per lesson and concept, so the author can fix the course material.
- Insights go further than corrections: per lesson and step, over every run
  (binned too), the page combines first-try wrong answers (with the wrong
  option or text), "Explain differently" and question threads, rubric items
  that lose points and their grouped deductions, retries and AI-written
  variants, known-term skips, corrections (`log_correction` records the step
  when called from a thread) and time on step (gaps over 30 min ignored). A
  weighted score ranks lessons and steps; zero-score steps are only counted.
  Rule-based suggestions (one list in `src/insights.ts`) turn the evidence into
  what to change. "Improve with AI" starts a `revise` build for one lesson:
  the builder gets the lesson's evidence, rewrites its `.md` and `.steps.yaml`
  keeping answered step ids, the review shows a line diff, and publish replaces
  the course keeping `previous/` like fill-steps.

## 7. Decided by the owner

- Ready courses; AI takes the learner through them (teach, exercise, grade,
  decide when to advance). The handbook is the model of how a course is run.
- Platform also offers a course creator (AI interview → course files).
- v1 = personal use + tuning, local browser app; v2 = cloud.
- Engine = local `claude` or `codex` subscription.
- Pass mark is learner-settable.
- Approach C — dynamic (AI-led conversation) while spending as few tokens as
  possible (§6.10).

## 8. Calls made by the designer (correct if wrong)

- Node/TypeScript server; React frontend; tutor tools exposed as an MCP server
  that the CLI is pointed at.
- Course = folder of markdown + `course.yaml`; enrollment = plain files.
- Claude default engine; Codex parity is "best effort" until tuned.
- Learner gets chat only; tutor runs Docker when the course needs it.
- Handbook import is a v1 requirement (it is the owner's live course).
- Project location `~/Documents/ai-tutor`.
- Lesson files may be outlines; the tutor improvises content (as ChatGPT did).
  The course creator therefore writes outlines + rules + rubric splits, not a
  full textbook.
- Gates = declared lesson exercises / module exams, plus learner-specific gates
  the tutor adds; a gate can cover several lessons.
- Rubrics: fixed split where the course defines one, otherwise authored by the
  tutor per scenario; every retest is a new assessment.
- Imported history = read-only legacy attempts, never counted for gates; resume
  point confirmed by the owner on import.
- App requires a learner answer between rubric and grade; practice/assessment
  label and critical-misconception flag are trusted from the tutor.

## 9. Left to the builder

Exact CLI flags for streaming/resume/MCP on each CLI (verify against installed
versions), UI component library, Mermaid renderer, file locking, how
"context getting long" is detected, prompt wording.
