# Translate a course — design

## Why
A course has one fixed language. To offer it in another language the owner wants a translation: a separate course with
the same structure, linked to the original so learners find their language.

## Decisions
- A translation is a separate course: own id, catalog card, progress, grades, ratings, insights, estimate and approval.
  Progress does not carry over. Later edits to one do not change the other.
- Who can translate: whoever can manage the course (its Team author owner, or a platform admin).
- Target languages: the app's languages except the course's own, and except a language that already has a translation
  of this course (one translation per language).

## Build
- New build kind `translate`: `{ sourceCourseId, language }`. The new course id is `<sourceId>-<lang>` (e.g.
  `ai-for-absolutely-beginner-ru`); title is translated by the AI.
- The draft starts as a copy of the source course. Units: `course` (course.yaml, tutor.md, placement.md, module.md and
  exam.md files) then one unit per lesson (lesson file + steps file). Same progress bar, validation, review and Publish
  flow as other builds.
- The AI translates every learner-facing text into the target language and adapts examples (currency, names, places)
  to that audience. It keeps every id, file name, YAML key, section heading (`## Key terms`, Practice labels...), step
  order, step types, kinds, gates, rubric item count and max points, variant count and every number in scenarios and
  arithmetic (units may be converted only if the result stays consistent everywhere). Short-answer `accept` lists are
  translated (numbers stay). No research step, no interview.
- course.yaml of the translation: `id` = new id, `language` = target, `translatedFrom: <sourceId>`; category translated.
- On Publish: owner = the author who started the build; team = the source course's team (public stays public); course
  approval as for any new course; the estimate is computed as usual.

## Linking ("Also in")
- Translations form a group: every course linked through "translated from", in any direction and any number of steps.
- `/api/courses/:id` (and the start page data) carries `translations: [{ id, language, title }]`, only courses the
  viewer may see.
- The syllabus page and the start page show "Also in: Русский · עברית" (language names, linking to each course).

## UI
- Course tools bar (owners and admins): "Translate…" opens a small dialog: target language select, "Translate" button →
  creates the build and opens it in the Course builder. Build cards show the kind "Translate" and the target language.

## Out of scope
Keeping translations in sync after edits; translating builds in progress; translating a translation's source back.
