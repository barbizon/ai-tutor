# AI Tutor

A local browser app that runs ready-made courses with an AI tutor. You pick a course and a pass mark, then talk to the
tutor in a terminal-style console. The tutor (your local `claude` or `codex` CLI) teaches; the app validates and stores
grades, gates and checkpoints as plain files.

## Run

```
npm install
npm start
```

Open http://127.0.0.1:4317 (set `PORT` to change it).

Prerequisites: Node 24+, and the `claude` CLI logged in. `codex` is optional and best-effort: it needs a model your
account supports (enter it in the setup panel).

## Where things live

- `courses/<id>/` - course content (read-only while running). Override with `AI_TUTOR_COURSES`.
- `data/enrollments/<id>/` - progress, attempts, messages, learner notes, checkpoints, transcripts. Override with `AI_TUTOR_DATA`.
- `platform/tutor-rules.md` - tutor behaviour shared by all courses. Edit it to tune the tutor.

## Add a course

```
courses/<id>/
  course.yaml      manifest
  tutor.md         persona and course-specific tutor rules
  placement.md     intake questions (never graded)
  modules/<NN>-<slug>/module.md, <lesson>.md, exam.md
```

`course.yaml` (exams are always gated; a lesson is gated when `gate: true`):

```yaml
id: my-course            # must equal the folder name
title: My Course
description: ...
audience: ...
defaultPassMark: 80
modules:
  - id: m1
    title: ...
    file: modules/01-basics/module.md
    lessons:
      - { id: l1-1, title: ..., file: modules/01-basics/01-intro.md, gate: true }
    exam:                # optional
      id: exam-m1
      title: ...
      file: modules/01-basics/exam.md
      rubricSplit: { concepts: 20, practical: 45, risks: 20, defense: 15 }   # must sum to 100
```

Lesson files can be short outlines (`## Learn`, `## Practice`, `## Evidence`, `## Rubric guidance`); the tutor expands them.

## Fake engine

`AI_TUTOR_FAKE_ENGINE=1 npm start` replaces the CLI with a canned tutor, so you can work on the UI without spending tokens.
A message containing `FAIL` simulates an engine error.

## Tests

`npm test && npm run typecheck`
