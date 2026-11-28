# Study time log — design

## Why
The owner wants to see how much time each learner really spends learning: every study period with its date, start and
end time, and totals. Today the app only keeps running totals (`activity.json`), so "when" is lost.

## Goals
- Keep every study period of a run: start, end, minutes, split by what the learner was doing.
- Learner sees their own log on their course screen ("My study time").
- Company admin sees each member's log on the Team member page, across that member's courses.
- Course insights shows the same split (learning / quick checks / exercise / assessment) for all learners together.

## Non-goals / anti-goals
- No change to how time is counted: the 30 s heartbeat and the 45 s break rule stay as they are (`BEAT_CAP_S`).
- No AI, no new tracking in the browser.
- No backfill: time from before this change shows in totals only, with no periods.
- No per-learner log in course insights (insights stays aggregate).

## How it works
- The existing heartbeat (`POST /api/enrollments/<id>/active`, `recordBeat` in `src/enrollment.ts`) already carries
  `itemId` and `stepId`. The time each beat adds is also added to the run's **open period**, kept in `activity.json`
  as `open: { start, end, kinds: { learning, checks, exercise, assessment, chat } }` (seconds).
- A beat that starts a new period (first beat, or a gap over `BEAT_CAP_S`) first closes the open one: it is appended
  as one line to `<enrollment>/sessions.jsonl` `{ start, end, seconds, kinds }` (ISO times, UTC), when it has at least
  one counted second.
- Reading a run's periods = the lines of `sessions.jsonl` plus the open period (it may still be running; it shows with
  its last beat as end).
- Kind of a beat, from the step type of the current lesson's steps file: `explain`/`example` → learning,
  `choice`/`short` → checks, `open` practice → exercise, `open` assessment → assessment; no step (chat-mode lesson)
  → chat.
- Times are shown in the viewer's local time zone; days and weeks are grouped in the browser.

## Screens
- **Learner, course screen:** a "My study time" panel/popover from the top tools: totals for today, this week and the
  whole course, then the period list, newest first, e.g.
  `Tue 26 Nov · 19:10–19:52 · 42 min · 25 learning · 9 checks · 8 exercise`.
- **Team member page:** a "Study time" section: totals (today / this week / all), per-course totals, the period list
  across all the member's live runs, each line with the course icon.
- **Course insights:** the "Time on the course" tile gets the kind split under it.

## API
- `GET /api/enrollments/<id>/study-time` (owner only) → `{ periods: Period[], total: seconds }`.
- `GET …/members/<uid>` (team and admin variants) gains `studyTime: { periods: (Period & { courseId, title, icon })[] }`.
- Insights summary gains `timeKinds: { learning, checks, exercise, assessment, chat }` (seconds, all runs).

## Approaches considered
1. **Append periods from the existing heartbeat (chosen):** smallest change, the counting rule stays the one already
   tested, and every period gets its step split for free.
2. Log every heartbeat and compute periods when reading: simple to write, but the file grows ~120 lines per study
   hour and every page view recomputes it.
3. Derive periods from message and answer timestamps: no new writes, but reading time between actions is guessed, not
   measured.

## Left to the builder
Exact panel layout and styling (must fit the new Maestrivo branding, light and dark, 390 px), naming of helpers.
