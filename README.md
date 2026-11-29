# Maestrivo

**Maestrivo is an AI tutor that teaches you a whole course, step by step, on your own computer.**

You pick a course, and the app walks you through it lesson by lesson: short explanations, examples, quick checks and
open tasks. An AI tutor (Claude, through the `claude` CLI on your machine) grades your answers against a rubric,
explains what was missing, answers your questions and lets you retry until you are happy with the grade. Your progress,
answers and grades are saved as plain files, and at the end you get a certificate with your strong and weak points.

What it does:

- **Teaches courses** - each lesson is a sequence of steps; you can ask the tutor anything at any step, retry tasks
  later to raise a grade (the best grade counts), and skip a hard checkpoint and come back to it.
- **Builds courses with AI** - describe a topic (or attach your own syllabus, notes or handbook) and the course builder
  writes the outline, lessons, exercises and assessments. Courses can be in English, Russian or Hebrew, and translated.
- **Works for teams** - a company can have its own courses, assign them to members, approve new ones and follow each
  member's progress.
- **Runs locally** - a Node app in your browser at `http://127.0.0.1:4317`; nothing leaves your computer except the AI
  calls made by your own `claude` CLI.

## Run

```
npm install
npm start
```

Open http://127.0.0.1:4317 (set `PORT` to change it).

Prerequisites: Node 24+, and the `claude` CLI logged in.

## Where things live

- `courses/<id>/` - course content (read-only while running). Override with `AI_TUTOR_COURSES`.
- `data/enrollments/<eid>/` - one directory per run of a course (an enrollment): progress, attempts, messages, learner notes, checkpoints, transcripts. Override with `AI_TUTOR_DATA`.
  The directory name is the enrollment id `<eid>`; `progress.json` holds the `courseId`. New runs are named `<courseId>-<YYYYMMDD-HHmmss>`.
  A course can have several runs (start over keeps the old one); `runNumber` is the 1-based order of a course's runs by `startedAt`.

## API

- `GET /api/courses` - catalog; each course has `runs: [{ id, runNumber, startedAt, binnedAt, percent, ... }]`.
- `POST /api/courses/:id/enroll` - always creates a new run (`{ passMark, engine, model }`), returns its `id`.
- `GET /api/dashboard` - one entry per non-binned run, with `runNumber` and `runCount`.
- `GET /api/enrollments/:eid/items/:itemId` - read-only record of one lesson: recap, key terms, grades with deductions, messages. `earlier` returns the messages written before lessons were tagged.
- `GET /api/courses/:id/insights` - corrections logged by the tutor (`log_correction`, and `correct_grade` as `tutor-error`) across all runs of a course, binned ones included: totals by cause, per lesson (course order) concepts with causes and the latest examples, and the last 50. Stored per run in `corrections.jsonl`. The UI shows it at `#/insights/<courseId>`.
- `GET|POST /api/admin/scan` - (admin) what the `claude` CLI on this computer can do: installed, login (`claude auth status`) and which of haiku/sonnet/opus answer. GET reads `data/scan.json` (login is refreshed on server start); POST re-scans and also probes each model with one tiny call. The model pickers in Settings offer only the models that worked (`available`).
- `GET /api/enrollments/:eid/export` - the whole run folder as one `ai-tutor-progress` JSON file (`{format, version: 1, courseId, enrollmentId, files}`). `POST /api/courses/:id/progress` takes such a file and restores it as a new run of the signed-in user (400 for another course, a wrong format or a path with `..` or a leading `/`).
- `GET|POST /api/enrollments/:eid/review` - review mode (no AI): the choice/short steps whose latest answer was wrong, then a check with the player's own checks. A right answer is stored in `review.jsonl` and leaves the list; attempts, grades, gates and position never change. The UI is `#/review/<eid>`.
- `GET /api/courses/:id/export` (owner/admin) - every text file of the course folder (no `previous/`) as one `ai-tutor-course` JSON file. `POST /api/courses/upload` takes such a file: it is checked with `validateCourse` in a temp dir and installed only without errors (409 `invalid` with `errors` otherwise). A new id makes the uploader the owner; an existing id can only be replaced by its owner or an admin, and the old folder is kept in `data/replaced-courses/`.
- `GET /api/enrollments/:eid/certificate` - (owner, 409 `not-completed` until the run is completed) learner, course, completion date, pass mark, average final score, and the "Stronger points" / "Points to work on" computed from rubric item scores (corrections applied) and first-try accuracy of choice/short steps. The printable page is `#/certificate/<eid>`.
- `GET|DELETE /api/enrollments/:eid`, `PATCH .../settings`, `POST .../turn|stop|bin|restore` - everything that acts on one run.

The browser console lives at `#/run/<eid>`; a passed lesson's record opens at `#/run/<eid>/item/<itemId>`. The console chat shows only the current lesson; `advance` takes a `recap` that is stored in `recaps.jsonl` and listed in the tutor's digest. The tutor's MCP server gets `ENROLLMENT_ID` and resolves the course from `progress.courseId`.
- `platform/tutor-rules.md` - tutor behaviour shared by all courses. Edit it to tune the tutor.

## Lessons with steps (the player)

A lesson can ship `<lesson>.steps.yaml` next to its `.md`. The app then plays the written steps in the console (explain,
example, choice, short, open) and calls the AI only inside threads attached to a step: grading an open answer, "Ask the
tutor", "Explain differently" and a comment on a choice reason. Lessons without a steps file keep the AI-led chat.
The console decides per lesson from `GET /api/enrollments/:eid/player` (`mode: 'steps' | 'chat'`); in steps mode `/turn`
answers 409 `steps-mode`. Questions the tutor parks as off-topic appear in the sidebar under "Later". The steps format and
how each step is shown are in [docs/course-format.md](docs/course-format.md); the UI lives in `public/player-view.js`.

## Users

Simple users, not an auth system. The first visit shows an "Enter your name" page (name + email); the user id is kept in the `ai_tutor_user` cookie. The email (trimmed, lower-cased) is the key: a new email creates a user, a known one signs in as that user (stored name kept). No password, no verification. **Log off** in the sidebar clears the cookie.

- `data/users.json` holds the users, `data/course-owners.json` maps course id to its creator (course.yaml stays free of user data).
- Runs and builds are private to their user. Which courses a user sees depends on their permissions (below); only a course's creator (or an admin) can add steps, improve with AI, see insights or delete it.
- Deleting a course moves its folder to `data/deleted-courses/<id>-<timestamp>/` (restore by copying it back and re-adding the owner entry by hand).
- Permissions combine, `perms` in `users.json`: **Learner** (platform: sees and takes all public courses), **Team Learner** (the team's courses), **Team Author** (uses the Course builder and Upload course for the team, sees and manages only their own courses), **Team Admin** (manages the team: members, invite code, team permissions, assigned courses; sees every member's progress on My Team). **Admin** (`admin: true`) stands alone: everything, including Teams and Admin. Team permissions only count while the user is in a team and are cleared when they leave. New sign-ins are Learners and the first user of an install is its Admin; joining by invite code adds Team Learner; whoever creates a team (or is chosen as its main user) gets Team Admin, Team Learner and Team Author. The platform Admin sets any permission (Admin > Users > Permissions…, `POST /api/admin/users/:id/perms` with `{ perms, admin }`), a Team Admin sets the three team ones for members of their own team (`POST /api/business/members/:userId/perms`). A team keeps at least one Team Admin, the platform at least one Admin.
- Every course has a team in `data/course-teams.json` (`{ courseId: teamId }`); a course missing there is public. A Team Author's new course (builder or upload) gets their team, an Admin's is public. Hidden courses answer 404 like missing ones on the course page, enroll and progress upload; a forbidden manage action is 403 (`not-owner`), and the builder and upload are 403 `not-author` without Team Author or Admin. Runs a user already started stay theirs when a course is no longer visible. Deleting a team makes its courses public. The main page's latest courses are public only.
- **Course approval:** a new course (builder publish or upload of a new id) waits for approval, kept in `data/course-approvals.json` (`{courseId: {status: 'pending'|'rejected', by?, at, reason?}}`; a course missing there is approved, so old courses are). A platform Admin's course, and a Team Admin's course for their own team, is approved at once. Public courses are approved by an Admin only, team courses by an Admin or their team's Team Admin. Until approved a course is visible only to its author and its approvers (404, no catalog, no latest-courses, no assignment for everyone else). Reject takes an optional reason: the course stays hidden, the author sees "Not approved: <reason>", and publishing again (revise, fill-steps, re-upload) puts it back to pending; updates of an approved course need nothing. API: `GET /api/admin/course-approvals`, `GET /api/business/course-approvals` (Team Admin, own team), `POST /api/courses/:id/approve|reject` (`{reason}`; 403 `not-approver`, 409 `not-waiting`). UI: Admin > Course approvals, My Team > Courses to approve, the Course tools bar and a chip on the author's card and page.
- Old data is migrated on read (written back with the next save): everyone gets Learner, a team member Team Learner, a business admin Team Admin, a course owner in a team Team Author; `role: 'admin'` / `admin: true` stays Admin. A team's Team Admins are the members with that permission (the old `admins` list in `businesses.json` is only read for the migration).
- The first user created takes over all runs, builds and courses that existed before users.
- API: `POST/GET/DELETE /api/session`; every other `/api/*` route answers 401 `no-user` without a known cookie.

## Business accounts

A user can create or join one company (at most one; Team Admins are members too). `data/businesses.json` holds `{ id, name, inviteCode, members, assigned, joined, createdAt }`. The invite code is 8 characters shown as `XXXX-XXXX` (dashes and case ignored on entry). Join from the Welcome page (optional "Company invite code", a bad code creates no user) or from the menu under your name in the sidebar, where you can also create or leave a company. The only Team Admin cannot leave while others remain; the last member leaving deletes the company.

- Team Admins get **My Team** (`#/team`): invite code (copy / new code), summary tiles, assigned courses (only the team's own courses can be assigned), and a table of members with team permission checkboxes, progress, average grade, on-screen time and per-assigned-course status. A member opens at `#/team/<userId>` (read-only: runs, gates passed with scores, recaps, time). Row action: remove.
- Members see assigned courses under "Assigned by <company>" at the top of My courses and a chip on the course page.
- API: `POST/GET /api/business`, `POST /api/business/join|leave`; Team Admin only (403 otherwise): `GET /api/business/team`, `GET /api/business/members/:userId`, `POST .../members/:userId/remove|perms`, `POST /api/business/invite/reset`, `PUT /api/business/assigned`. `POST /api/session` also accepts `inviteCode`.
- Stats reuse the My courses dashboard numbers (`src/dashboard.ts`) over each member's live runs; code in `src/business.ts`, `src/team.ts`, `public/team-view.js`.

## Credits and plans

AI is prepaid. 1 credit = 1 cent of the user's price. After every AI turn, `recordUsage` (`src/usage.ts`) logs the tokens and
model in `usage.jsonl` and charges the turn to the paying wallet (`src/credits.ts`): credits = cost × (1 + markup ÷ 100) × 100, where cost
comes from the model's four rates in Admin > Settings > Advanced: AI prices (USD per 1M tokens: new input, cache write, cache read, output;
defaults are the list prices of Haiku/Sonnet/Opus 5.5, and an empty rate means the list price). The Claude CLI reports cache writes
separately (`written`), so they are charged at their own rate (2× input for the CLI's 1-hour cache).
A Team learner or Team author pays from the team's wallet, everyone else from their own, platform admins are not charged.

- Wallets live in `data/wallets.json` (`user:<id>` / `team:<id>`: `balance`, `lastAdded`, `topUpAt`), every change in `data/wallet-history.jsonl` (`free`, `plan`, `gift`, `use`), plan requests in `data/credit-requests.json`; rates, markup percent, free starts, alert percent and plans in `settings.json` (an older `margin` m is read as a markup of (m − 1) × 100 %, a missing write rate as 2× the input rate).
- Free start: a user's wallet is created the first time it is needed (first sign-in; existing users too) with "Free start" dollars × 100 credits (the card shows what it costs you at the current markup). A team wallet is created the same way with "Free start for a team" (default 0).
- At 0 or below every AI route answers 402 `no-credits`; a turn that started with credit may end slightly below 0. Non-AI features keep working, and a course build pauses before its next unit.
- Plans (default Starter 500, Plus 2,000 with 10% off, Pro 5,000 with 20% off, editable in Settings; the price is credits ÷ 100 dollars minus the plan's discount, shown as "$18 (10% off)"): the user, or a Team admin for the team wallet, picks one on **Add credits** (`#/credits`) which stores a pending request; Admin > Credit requests approves (adds the credits) or declines. Admins can also gift credits to a user or a team. Team members who are not Team admins are told to ask their Team admin.
- A sticky strip at the top right of every signed-in page shows "Credits left: 420 of 500" ("Team credits left" for team members; balance of what was added last) with a slim bar (amber at or below the alert %, red at 0) and an "Add credits" link, or "Ask your Team admin" for team members; it refreshes after every AI reply (`creditMeter('top')`, `paintCredits`, `refreshCredits` in `public/util.js`). The thin sidebar rail keeps only a small %; one banner per top-up at the alert level and one at 0.
- Settings are cards (AI on this computer, Models, Pricing with live examples, Plans, Course limits, Advanced: AI prices), each with its own Save; `PUT /api/admin/settings` takes any subset of the fields.
- Credits per course: every charge (the `usage.jsonl` line, and the wallet `use` line as `spend`) also records `courseId`, `enrollmentId`, `itemId` and the kind (`tutor`, `thread-ask`, `thread-explain`, `thread-reason`, `grade`, `variant`, `build` + `buildId`); admins too. `src/spend.ts` reads it: `creditsByCourse` (total, per learner, run, lesson, averages per learner, lesson and finished run), `creditsByUser`. Older lines without a course are ignored. Shown in Course insights ("Credits used"), the Course tools bar and each member's course line on My Team.
- Estimated credits per course (`src/estimates.ts`, `data/course-estimates.json`, never in the course folder): saved on builder publish, course upload and, for courses without one, at startup. Structure: chat lesson = 20 tutor replies; steps lesson = open steps × graded answer + 3 tutor replies; exam = 2 graded answers; rounded up. After 3 finished runs with spend the average per finished run is used instead (`measured`, worked out on read). `estimatedCredits` + `estimateBasis` are on `/api/courses`, the course page and `/api/latest-courses`; chips on cards, hero and "Just added", and the start page says "needs about N credits, you have M" with an "Ask for more credits" link when short (never blocks).
- API: `GET /api/credits` (also `credits` in the session), `GET /api/plans`, `POST /api/credits/request { planId }`; admin: `GET /api/admin/credit-requests`, `POST .../:id/approve|decline`, `POST /api/admin/gift { userId | teamId, credits }`. Admin Users and Teams tables show balances; My Team shows the team balance and credits used per member this month.

## Course builder

**Course builder** in the sidebar (`#/builder`) creates a course with the AI. Give a title, a description and a model
(Claude only). The AI interviews you in a chat, proposes an outline (shown as a card next to the chat), and **Approve and
generate** writes every file as a draft under `data/builds/<id>/draft/`. Generation runs on the server: you can leave the
page and come back, **Stop** and **Resume** work any time. In review the validator result, the file tree and a read-only
viewer are shown; **Fix with AI** sends every error to one fresh AI call, and **Publish** (only with 0 errors) moves the
draft into `courses/`. On **All courses**, a course with lessons that have no steps file shows **Add missing steps (N)**:
the same flow writes only the missing steps files into a copy, and publishing replaces the course (the old folder is kept
in `data/builds/<id>/previous/`). The UI is `public/builder-view.js`; the engine and routes are `src/builder.ts`,
`src/builds.ts` and `/api/builds` in `src/server.ts`. The builder writes to the contract in
[docs/course-format.md](docs/course-format.md).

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

The full authoring contract (every file, field and lesson section) is in [docs/course-format.md](docs/course-format.md).
Check a course before using it:

```
npm run validate-course -- <id>
```

It prints errors (missing files or sections, rubricSplit not 100, malformed key terms; exit code 1) and warnings
(a bold term in Practice or Evidence that no lesson has taught yet).

Lesson files can be short outlines (`## Learn`, `## Practice`, `## Evidence`, `## Rubric guidance`); the tutor expands them.

## Fake engine

`AI_TUTOR_FAKE_ENGINE=1 npm start` replaces the CLI with a canned tutor, so you can work on the UI without spending tokens.
A message containing `FAIL` simulates an engine error.

## Tests

`npm test && npm run typecheck`

## License
Free for personal, non-commercial use on your own computer. Commercial use, running it for other people, and
redistribution need a written agreement with the author. See [LICENSE](LICENSE).
