# Week review — design

## Why
At the end of each lesson ("Week" in the long courses) the learner wants one place that says how the week went and how to
get better: a summary, the exercises and grades, what is not strong yet, recommendations, and exercises to improve.

## Decisions (owner approved)
- A **Week review** page for every finished lesson of a steps-mode course (lessons with a `.steps.yaml`; chat-mode lessons
  and exams without steps are out of scope).
- Drills are **practice only**: they build skill and are graded for feedback, but never change the lesson's grades, gates,
  certificate or progress. The real grades are raised with the existing "Try again" on the original tasks.
- One AI call writes the summary, the recommendations and the drills, once per lesson (cached); the learner can ask for a
  fresh set ("New drills"), which is another call.

## Where it shows
- When a lesson ends, the "✓ Lesson complete" card in the player (`public/player-view.js`, `finished`) gets a primary
  button **"Week review"** next to "Continue to the next lesson" (which becomes secondary).
- Route `#/week/<eid>/<itemId>`; reachable later from the course map (a passed lesson's record page,
  `#/run/<eid>/item/<itemId>`, gets a "Week review" link) and from My courses → Tasks (link per lesson).
- The page always has "Continue to <next lesson title>" (or "Back to the lesson" when the run is elsewhere) at the top
  and bottom. It never moves the learner's position.

## The page, top to bottom
1. **Header:** lesson title, "Week review", finished date.
2. **Summary** (AI, 4–6 sentences): what the week covered and how the learner did, in the course language.
3. **Exercises and grades** (from data, no AI): a table of the lesson's graded open tasks — title, kind (Practice /
   Assessment), tries (`25 → 87 → 96`), best, passed/not passed/skipped, and "Try again" for not passed (reuse
   `taskGrades` and the task page `#/task/...`). Below it: checks (choice/short) — "N of M right first time", listing the
   ones answered wrong first with a link to Review mode (`#/review/<eid>`) when it has items.
4. **What is not strong yet** (from data): the rubric items of the week that lost points (best grade per task), each with
   its deduction reasons, and the checks wrong on the first try — reuse/extend the point logic in `src/certificate.ts`
   scoped to one lesson. Empty state: "Nothing weak this week — every task and check was right."
5. **Recommendations** (AI): 2–4 concrete items, each naming the weak point, what to do, and which step to re-read
   (step title, linking to the lesson record).
6. **Practice the weak points** (AI): 2–3 short drills, each targeting one weak point: a task (5–10 lines expected), a
   one-line "Judged on". Each drill has "Answer" → the existing answer editor (`h.openEditor`-style, task left / answer
   right) → graded in a thread like an open step (score out of 100 against a 2–3 item rubric the AI wrote with the drill),
   with feedback. Tries shown per drill. Grades here are labelled "practice — does not change your grades".
   "New drills" asks the AI for a fresh set.

## Storage
- `data/enrollments/<eid>/week-reviews.json`: `{ [itemId]: { at, summary, recommendations: [{weak, todo, stepId}], drills:
  [{id, weak, task, rubric: [{name, max}]}] , previous?: [...] } }`. Drill grades are attempts of type `drill`
  (`{type:'drill', itemId, drillId, total, items, feedback, at}`) in a separate `drills.jsonl`, never in `attempts.jsonl`,
  so `effectiveScores`, gates, certificates, insights and team stats never see them.
- Drill threads use a new thread mode `drill` (ThreadMode), tied to `itemId` and a `drillId`; its prompt carries the drill
  and its rubric, and a `record_drill_grade` tool (or reuse the grade tool path with the drill flag) writes the drill
  grade. ask-style follow-ups in that thread are fine.

## AI call (`week` thread mode, one shot, like `variant`)
- Input: lesson title and goal, the lesson's key terms, the "Grades in this lesson" section (`lessonGrades` in
  `src/prompt.ts`), checks wrong first time with the question text, the weak points computed above, course language.
- Output: strict JSON (summary, recommendations, drills) validated by the server; one retry on invalid JSON, then an
  error message on the page ("Could not write the review — try again") with a retry button; the data sections still show.
- Charged like any AI turn (`recordUsage`); `needCredits` before the call.
- Tutor rules: add a short "Week review" section to `platform/tutor-rules.md` (language = course language; drills target
  only listed weak points; never give the drill's model answer before the learner answers; drills never change grades).

## API
- `GET /api/enrollments/:eid/week/:itemId` — data part + cached AI part (null when not written yet). 404 for a lesson not
  finished (position not past it) or not steps-mode.
- `POST .../week/:itemId/write` (stream) — writes the AI part (first time or "New drills").
- `POST .../week/:itemId/drill/:drillId/answer` (stream) — grades a drill answer; `POST .../thread/:tid` continues as today.

## Out of scope
Drills counting toward grades, week reviews for chat-mode lessons, team/admin views of week reviews.

## Tests (node:test, fake engine, temp data dirs — never the real data/)
- GET before writing: data part correct (tasks with tries/best/passed, checks first-time stats, weak points), AI part null.
- write: stores summary/recommendations/drills; fake engine returns valid JSON; invalid JSON → retry → error.
- drill answer: grade stored in drills.jsonl; `taskGrades`, `effectiveScores`, gate status and certificate unchanged.
- 404 for an unfinished lesson; position never changes.
