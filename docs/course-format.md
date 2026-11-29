# Course format

The authoring contract for a course, for people and for the future AI course builder. Everything here is what the
loader (`src/courses.ts`), the prompt builder (`src/prompt.ts`), the lesson record (`src/server.ts`) and the tutor
rules (`platform/tutor-rules.md`) actually use. Check a course with:

```
npm run validate-course -- <course-id>
```

The course builder (**Course builder** in the app, see the README) writes courses to exactly this contract and runs the
same validator on its draft before it lets you publish.

Errors must be fixed; warnings are advice (see "Validator" at the end).

## Folder layout

```
courses/<id>/
  course.yaml          manifest (required)
  tutor.md             persona and course-specific rules (required)
  placement.md         intake questions (optional)
  modules/<NN>-<slug>/
    module.md          one per module
    <lesson>.md        one per lesson
    exam.md            optional, one per module
  templates/*.md       optional
  env/                 optional
```

The folder name must equal `id` in course.yaml. File names and the `modules/<NN>-<slug>/` folders are free; only
the paths written in course.yaml matter. Use `NN-` prefixes and lesson-id-based names so the folder sorts in course order.

## course.yaml

| Field | Required | Rules |
|---|---|---|
| `id` | yes | Equal to the folder name. |
| `title` | yes | Shown on cards and in the console. |
| `description` | no | One or two sentences for the catalog card. |
| `category` | no | The field the course belongs to, for example `Software architecture` or `Cooking`. Shown as a chip in the UI and given to the tutor and the course builder (they use it to frame web searches and pick examples). Default empty. |
| `language` | no | `en` (default), `ru` or `he`: the language the course is written in. One per course, set when it is created. The validator rejects any other value. Ids, file names, YAML keys and the format's section headings stay English whatever the language. |
| `translatedFrom` | no | The id of the course this one was translated from. Set by the builder's Translate build; the app uses it to show "Also in" links between a course and its translations. Leave it out for an original course. |
| `audience` | no | Who it is for and the time it takes. |
| `style` | no | `deep` (default) or `practical`. Selects the teaching loop in the tutor rules and the lesson sections the validator checks. |
| `defaultPassMark` | no | 1-100, default 80. The learner can change it per run. |
| `icon` | no | One emoji, default 📘. |
| `color` | no | CSS colour, for example `"#4b3fa8"`. A colour derived from the id is used when absent. |
| `modules` | yes | List, in teaching order. |

Each module: `id`, `title`, `file` (its module.md), `lessons` (list, may be empty) and an optional `exam`.
Each lesson: `id`, `title`, `file`, optional `gate: true`. Each exam: `id`, `title`, `file`, `rubricSplit`.

- Item ids (lessons and exams) are unique across the whole course. The course is taught in the order listed:
  each module's lessons, then its exam.
- A lesson is **gated** when `gate: true`: the learner cannot move on until a graded assessment reaches the pass mark.
  Exams are always gated. An ungated lesson ends once its exercise has been graded.
- A gated lesson with a steps file needs an `open` step with `kind: assessment` (the validator checks it), otherwise
  nobody can pass it. `gate: true` on a step is only for an assessment.
- `rubricSplit` is the fixed rubric for an exam: item names with points that **sum to 100**. The tutor must publish a
  rubric with exactly these items. Lessons have no fixed split; the tutor writes the rubric from "Rubric guidance".
- Put a lesson title in the form `"Week 1: Architecture fundamentals"` if the learner should see a prefix; the UI
  shows `Week 1 — Architecture fundamentals`.

```yaml
id: ai-native-architect
title: AI-Native Software Architect
description: A 24-week guided path to senior-level architectural reasoning.
audience: Software engineers who want to choose, defend and operate designs. About 5 hours per week.
style: deep
icon: "🏛️"
color: "#4b3fa8"
defaultPassMark: 95
modules:
  - id: m1
    title: Systems Thinking & Architecture
    file: modules/01-systems-thinking/module.md
    lessons:
      - { id: w01, title: "Week 1: Architecture fundamentals", file: modules/01-systems-thinking/w01-architecture-fundamentals.md, gate: true }
    exam:
      id: exam-m1
      title: "Exam 1: ordering platform"
      file: modules/01-systems-thinking/exam.md
      rubricSplit: { concepts: 20, design: 45, risks: 20, defense: 15 }
```

## tutor.md

Purpose: who the tutor is for this course. It is placed in the system prompt after the generic rules and before the
course outline, on every turn.

- Persona (role, tone) and course-specific instructions only: the kind of examples to use, how to judge fairly in this
  domain, domain facts the tutor must not get wrong, how to use `templates/`.
- Do not repeat the generic rules (teach before asking, rubric first, grading fairness, gates, tool use). They live in
  `platform/tutor-rules.md` and apply to every course.
- Keep it short: it is paid for on every turn.

```markdown
# Tutor persona

You are a casual kitchen buddy. Chatty, relaxed, a little funny, never preachy.
Keep every message to a few short sentences. Don't explain science unless it changes what to do.
```

A deep course usually adds sections such as `## Role`, `## Practical focus`, `## Fair judgment` (what is an incorrect
design versus an optional detail), `## Accuracy` (what to verify in current docs) and `## Turns` (never dump a whole
module in one message; "Tutor notes" are for the tutor and are not read out).

## placement.md (optional)

Purpose: intake questions that set pace and starting examples. It is added to the prompt only while the learner has no
messages yet; a returning learner never gets it again.

- State that it is never graded, never recorded as a grade and never skips prerequisites.
- A short baseline diagnostic (about 5 questions) and intake questions (experience, weekly time, preferred domain, goal).
- End with what the tutor does afterwards: say in two or three lines where to start and why, then begin.
- Practical courses can omit it when the lesson's own "Ask" covers the intake.

## module.md

Purpose: the module's outcomes and what it contains. The tutor reads it with `read_course` when it needs the
module; it is not in the prompt by default. Keep it to a few lines.

```markdown
# Module 1: Systems Thinking & Architecture (weeks 1-4)

## Outcomes
- Reason about requirements, boundaries and interfaces, and explain a design clearly.

Lessons: w01 to w04, each gated. Then exam-m1.
```

## Lesson files (style: deep)

Purpose: the outline the tutor expands at run time. Only the **current** lesson file is in the prompt, in full, so
keep a lesson to roughly one page. Sections are `##` headings, in this order. The validator requires all eight
(heading text matched by its start, case-insensitive).

### `## Outcomes`
What the learner can do afterwards: 2-4 bullets, each starting with a verb.

### `## Key terms (teach before asking)`
Every term a graded task will use, one per line, in exactly this format:

```markdown
- **Idempotent**: doing it twice has the same effect as doing it once, so duplicates are harmless. Example: chat app: "mark message 42 as read" twice leaves one read flag.
```

- Format: `- **Term**: definition. Example: ...` (a plain-words definition, then a concrete example on a familiar topic).
- The tutor shows the term names as a numbered list at the start of the lesson; the learner says which they already
  know, and only the rest is taught. The names are also shown in the lesson record, so keep them short.
- Teach before asking: a term used in Practice or Evidence must appear here or in an earlier lesson's Key terms.
  If the lesson needs no new terms, still keep the heading and list the terms it relies on.

### `## Learn`
The content to teach, as terse bullets, plus any formulas or reference numbers (capacity arithmetic, rules of thumb).
It is a checklist for the tutor, not prose to read out.

### `## Worked example idea`
One scenario the tutor walks through step by step before the learner is asked anything. Numbered steps and a closing
line saying what to point out ("what is persisted at each step, what a duplicate does").

### `## Practice`
The closing graded exercise. It must have these four lines, each starting with its bold label:

```markdown
## Practice
- **Deliverable**: a requirements document for a vague online-ordering idea.
- **Format and size**: a list of 8-12 one-line items, each tagged Must / Should / Could; every non-functional item carries a number.
- **Format example (different topic)**: "Must | Functional | A member can borrow a book and see its due date".
- **Judged on**: requirements are measurable, prioritized and correctly classified.
```

- The format example must be on a different topic than the task and show shape only, never the answer.
- Do not put other bold text in Practice or Evidence unless it is a key term (see warnings below).

### `## Evidence`
What the learner submits to pass the gate: the artifact plus what they must defend or explain. One or two sentences.

### `## Rubric guidance`
The basis for the rubric the tutor publishes before the exercise (a fixed split does not apply to lessons):
- "A strong answer shows:" 3-5 bullets of what earns full credit;
- "Critical misconceptions that fail the gate:" bullets. A critical misconception fails the gate whatever the score,
  so list only mistakes that would cause real harm if applied.

### `## Tutor notes`
Tutor-only material, never shown to the learner: remediation drills for weak spots, common wrong answers, what not to
require (equivalent designs are fine), and how to build the retest (a different domain, never the same scenario).

## Steps files (written lessons, optional)

A lesson may have `<lesson file without .md>.steps.yaml` in the same folder (`w01-x.md` -> `w01-x.steps.yaml`). The app
then plays the steps in order and calls the AI only inside short threads attached to a step. Lessons without a steps file
keep the AI-led chat. The lesson `.md` stays as it is: its Key terms and Tutor notes are the AI's context for the threads.

```yaml
steps:
  - id: s1                       # unique within the lesson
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
    reason: false                # true = the learner adds a reason; the AI comments (ungraded)
  - id: s6
    type: short
    question: 100 arrivals/min, 10 processed/min for 10 min. Backlog?
    accept: [{ number: 900, tolerance: 0 }]   # or { text: "..." }: case-insensitive, trimmed
    why: ...
  - id: s9
    type: open
    kind: assessment             # practice | assessment
    gate: true                   # counts for the lesson gate (assessment only)
    task: |                      # must contain the four lines below
      ...
    rubric: [{ name: Requirements, max: 40, guidance: ... }, ...]   # sums to 100
    variants: [{ id: v1, scenario: ... }, { id: v2, scenario: ... }]  # at least 2 for a gated step
    notes: |                     # tutor-only: what a strong answer covers, critical misconceptions
      ...
```

- `explain` and `example` are shown by the app (Next to continue). An `explain` with a `term` is skipped when the learner
  already knows that term.
- `choice` and `short` are checked by the app. A number answer matches within its `tolerance` (a unit after the number
  is fine); a text answer matches case-insensitively.
- `open` is graded by the AI against the written rubric. The `task` must contain the four lines **Deliverable**,
  **Format and size**, **Format example**, **Judged on** (see Practice above). A gated step uses its `variants` one per
  attempt; when they run out the AI writes a new scenario, which is logged as a correction with cause `generated-variant`.
- Learner-visible: titles, bodies, questions, options, tasks and rubric names. Never shown until answered: `answer`, `why`,
  `accept`. Never shown: `guidance`, `variants` not yet in use, `notes`.

The validator reports: an unknown `type`, a duplicate step `id`, a choice `answer` that is not among the options, a rubric
that does not sum to 100, a gated `open` step with fewer than 2 variants, a `term` that is not a Key term of the lesson,
and an `open` task missing one of the four lines.

### How the player shows a steps lesson

- Finished steps stack above as one muted line each (a tick or cross and the score); the current step is a card below.
- `explain` / `example`: **Next**, **I know this** (only when the step has a `term`) and **Explain differently**.
- `choice`: the options as buttons; after the answer the card shows right or wrong plus `why`. With `reason: true` a box
  asks for the learner's reason and the AI comments on it (not graded).
- `short`: a one-line input and **Check**, then `why`.
- `open`: the task, the scenario of the current attempt (the next written `variant`) and the rubric names with their
  points. **Write answer** opens the editor with the task shown on top. A failed gated attempt offers **Write a new answer**
  with the next scenario; when the written scenarios run out the card offers **Get a new scenario**.
- Every card has **Ask the tutor**. A thread (grade, ask, explain differently, reason) renders inside its card: the
  learner can reply as long as the talk stays on the step, and leaves with **Back to the lesson** or the step's Next.
  Off-topic questions get one line from the AI and land on the **Later** list in the sidebar.
- The header shows "Step N of M" and the gate status. When the gate is passed on the last step the lesson ends and a
  **Continue to the next lesson** button appears.

## Lesson files (style: practical)

A practical course teaches the learner to do a real thing, so its lessons are short and need none of the deep
sections. The validator checks no sections for them (only a Key terms line, if present, must be well-formed). Derived
from the boiled-eggs fixture (`test/fixtures/courses/boiled-eggs/modules/01-boil.md`), a gated practical lesson has:

- `## Key terms (teach before asking)`: only the terms the steps use, same line format as above.
- `## Ask`: the few questions that tailor the steps (target result, equipment).
- `## Steps to give`: short numbered steps.
- `## Why`: one sentence, used only when it changes what to do.
- `## Check the result`: what to ask the learner after they did it.
- `## Rubric (publish before the learner reports)`: what a good real result looks like. The tutor grades from the
  learner's report.

An ungated "on demand" lesson (`02-fix.md` in the fixture) is just a title, a line saying when to use it, and a list of
symptom to cause to fix. Practical lessons have no written-scenario exercises and no theory quizzes.

## Exam files

Purpose: a gated assessment after a module's lessons, with a fixed `rubricSplit` in course.yaml. The exam file is in
the prompt while the learner is on it. Sections used by the real course:

- `## Format`: the parts and their points; they match the `rubricSplit` names (concepts 20, design 45, risks 20, defense 15).
  State the scope: only what the module's lessons taught; define any other term before asking.
- `## Pass rule`: pass mark plus no critical misconception; if not passed, remediate the weakest areas and retest
  with a different scenario. Say that the rubric is published first and solutions are withheld until after submission.
- Optional `## <Scenario>` or specification sections for the task itself (for example a capstone's architecture packet).

## templates/ (optional)

Plain markdown the tutor can offer when the learner writes the matching artifact (an ADR, a review checklist, a
reflection). Not in the prompt; the tutor reads them with `read_course` (path `templates/adr.md`), and `tutor.md`
should say when to offer them.

```markdown
# ADR: <title>

- Status: proposed | accepted | superseded

## Context
## Decision
## Consequences
```

## env/ (optional)

Supporting files for hands-on exercises (a docker-compose file, Dockerfiles, sample data). The app does not load or
run anything from `env/`; the tutor can only read files there with `read_course`. Add it only when an exercise
needs files the learner is told to use, and keep exercises answerable in chat.

## Validator

`npm run validate-course -- <id>` prints each finding and exits 1 when there are errors.

Errors: the loader fails (bad id, missing manifest, invalid style); tutor.md, a module file or a lesson or exam file
named in course.yaml is missing; a rubricSplit does not sum to 100; in a deep course, a lesson lacks one of the eight
sections, a Practice section lacks one of its four lines, or a Key terms line is malformed.

Warnings: a bold term in a Practice or Evidence section that is not among the Key terms of that lesson or an earlier
one (case-insensitive; a trailing "(...)" in a term name is ignored for the match). The labels of the four Practice lines
are not terms.
