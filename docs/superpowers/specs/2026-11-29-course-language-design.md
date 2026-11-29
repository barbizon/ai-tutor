# Course language — design

## Why
Courses are written in one language, and a catalog mixing languages looks wrong. The owner wants to build courses in
English, Russian and Hebrew and let each learner see the courses in their language.

## Decisions
- Languages for now: `en` (English), `ru` (Русский), `he` (עברית). One list in code, so adding one later is one line.
- A course has one language, chosen when it is created and fixed afterwards. Translating a course is a later feature.
- The app interface (buttons, menus, pages) stays English.
- The tutor answers in the language the learner wrote in; the course material stays in the course language.
- A team has a default course language, English unless its Team admin changes it.

## Course
- `course.yaml` gets `language: en | ru | he`. Missing means `en` (every existing course). The validator rejects an unknown
  value. `language` is on `/api/courses`, `/api/courses/:id` and `/api/latest-courses`.
- Course upload keeps the file's language (missing: `en`).

## Builder
- The new-course form gets a Language select (English, Русский, עברית; default: the author's course language, see below).
  Stored on the build (`language`), shown on the build card, written to course.yaml by the "course" unit.
- `fill-steps` and `revise` builds use the course's language.
- Builder rules: write every learner-facing text in the build language (lessons, steps, questions, options, `why`,
  tasks, rubric names and guidance, scenarios, notes, tutor.md, placement, module and exam files, outline titles and
  goals). Ids, file names, YAML keys and the format's section headings (`## Key terms`, `## Practice`, the four Practice
  line labels...) stay English: the app reads them. Research uses sources in that language where they exist; examples
  fit that audience (currency, names, places). Short-answer `accept` values are in the course language.
- The interview (questions to the owner) is in the owner's language as they write it.

## Tutor
- Tutor rules: the course language is in the prompt header ("Course language: Russian"). Teach, give feedback and grade
  in the language of the learner's last message; when the learner has not written yet, use the course language. Course
  quotes (terms, rubric names) may stay as written.

## Hebrew (right to left)
- Course content (lesson text, step cards, scenarios, task page), tutor messages and the learner's bubbles render with
  `dir="auto"` so Hebrew lines run right to left and mixed English lines stay correct. Code blocks stay left to right.

## Learner's course language and filtering
- Team: `language: 'en' | 'ru' | 'he'` on the team (businesses.json), default `en`. My Team has a "Course language" select
  for the Team admin.
- `User.courseLanguage?: 'en' | 'ru' | 'he'`. Unset: a team member gets the team's language; anyone else the browser
  language (`navigator.language` prefix) when it is one of the three, else `en`. The first time it is read it is saved.
  Joining a team does not overwrite a language the user already set.
- Profile page: a "Course language" select next to Theme.
- All courses: shows only courses in the selected language. A small language picker at the top (the three languages
  plus "All languages") changes the view; the pick is remembered per browser (localStorage, try/catch). Default: the
  user's course language.
- Main page "Just added" (not signed in): courses in the browser language, else English; none in that language → English.
- My courses: every started course, whatever its language.
- My Team assign dialog: the same language picker, default the team admin's course language.
- Admin, Teams, Course insights, Archived, Course approvals: all courses, with the badge.

## Badge
- A small chip with the language code (EN / RU / HE, title = full name) on course cards in All courses, the start page,
  the syllabus hero and "Just added" — shown only when the course language is not the viewer's course language or when
  "All languages" is picked, so a single-language catalog stays clean.

## Out of scope
Translating a course, a translated app interface, more languages.
