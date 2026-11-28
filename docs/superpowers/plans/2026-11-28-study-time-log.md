# Study time log — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep every study period of a run and show it to the learner, the company admin and in course insights.

**Architecture:** `recordBeat` also feeds an open period in `activity.json`; a new period closes the old one into
`sessions.jsonl`. A small `src/study-time.ts` reads periods and totals; three screens render them.

**Tech Stack:** Node 24, TypeScript run directly, node:test, vanilla JS UI.

**Spec:** docs/superpowers/specs/2026-11-28-study-time-log-design.md

## Global Constraints
- Counting rule unchanged: `BEAT_CAP_S = 45`, first beat after a pause adds 0.
- No AI calls. Tests use temp `AI_TUTOR_DATA` / `AI_TUTOR_COURSES`, never real data/ or courses/.
- Never touch port 4317; UI checks on a temp server, light + dark, 1280 and 390 px, no horizontal scroll.
- Commit per task, message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; never push.

## Review Focus
- A learner closes the tab mid-period and comes back the next day: yesterday's period must be closed with its last
  beat as end, not stretched to today.
- Two tabs on the same run send interleaved beats: total must not double (it doesn't today; periods must not either).
- A chat-mode lesson (no steps file) counts as `chat`, not crash.
- A run restored from an uploaded progress file keeps its periods (sessions.jsonl travels with the folder).
- Old runs with an `activity.json` without `open`: no error, totals as before, empty period list.

---

### Task 1: Record periods

**Files:**
- Modify: `src/enrollment.ts` (`Activity` type, `recordBeat`)
- Create: `src/study-time.ts`
- Test: `test/study-time.test.ts`

**Interfaces:**
- Produces: `type Kind = 'learning' | 'checks' | 'exercise' | 'assessment' | 'chat'`;
  `type Period = { start: string; end: string; seconds: number; kinds: Record<Kind, number> }`;
  `kindOf(course: Course, itemId: string, stepId: string | null): Kind` (study-time.ts);
  `readPeriods(eid: string): Period[]` (closed lines + open period, newest first).
- `recordBeat(eid, itemId, stepId, first, now)` keeps its signature; it looks up the kind via the run's course.

- [ ] **Step 1: Failing tests** in `test/study-time.test.ts` (fixture course steps-demo, beats with explicit `now`):
  - `beats 30 s apart on an explain step make one open period of 60 s learning` → after beats at t, t+30, t+60:
    `readPeriods(id)` = one period, `seconds: 60`, `kinds.learning: 60`.
  - `a gap over 45 s closes the period into sessions.jsonl` → beats t, t+30, then t+200: two periods; the older has
    `end` = t+30 ISO.
  - `choice → checks, open practice → exercise, open assessment → assessment, no steps file → chat`.
  - `an old activity.json without open reads as no periods` → write `{total: 90, lastBeatAt: 0, items: {}}`, expect `[]`
    and total untouched.
- [ ] **Step 2:** `node --test test/study-time.test.ts` → FAIL.
- [ ] **Step 3:** Implement: add `open?: { start: number; end: number; kinds: Record<Kind, number> }` to `Activity`; in
  `recordBeat`, when the beat adds 0 because it starts a period, flush a non-empty `open` to `sessions.jsonl` and start a
  new `open` at `now`; otherwise add `add` seconds to `open.kinds[kind]` and set `open.end = now`.
- [ ] **Step 4:** Tests pass; full `npm test` green.
- [ ] **Step 5:** Commit "Keep every study period of a run".

### Task 2: Learner's "My study time"

**Files:**
- Modify: `src/server.ts` (route), `public/console-view.js` (top tool + panel), `public/styles.css`
- Test: `test/study-time.test.ts`

**Interfaces:**
- Consumes: `readPeriods`. Produces: `GET /api/enrollments/<id>/study-time` → `{ periods: Period[], total: number }`.

- [ ] **Step 1: Failing test** `the study-time route returns the owner's periods and refuses another user` (200 with one
  period after three beats; 404 for a second user, like other run routes).
- [ ] **Step 2:** FAIL. **Step 3:** route + a "⏱ <total>" top-tools chip opening a panel: Today / This week / All
  totals, then period lines `Tue 26 Nov · 19:10–19:52 · 42 min · 25 learning · 9 checks · 8 exercise` (local time;
  kinds with 0 left out). **Step 4:** tests green + screenshots light/dark 1280/390. **Step 5:** commit.

### Task 3: Team member "Study time"

**Files:**
- Modify: `src/team.ts` (`memberJson`), `public/team-view.js` (`showMember`), `public/styles.css`
- Test: `test/business.test.ts` (or the team test that covers `memberJson`)

**Interfaces:**
- Produces: `memberJson(...).studyTime = { periods: (Period & { courseId: string; title: string; icon: string })[] }`
  over the member's live runs, newest first.

- [ ] **Step 1: Failing test** `a member's study time lists periods of all their runs with the course title`.
- [ ] **Step 2:** FAIL. **Step 3:** build it; render totals (today / this week / all), per-course totals, the list
  with course icons, under the runs. **Step 4:** green + screenshots (company admin and platform admin views).
  **Step 5:** commit.

### Task 4: Kind split in course insights

**Files:**
- Modify: `src/insights.ts` (summary), `public/insights-view.js` (time tile)
- Test: `test/insights.test.ts`

**Interfaces:**
- Produces: insights summary `timeKinds: Record<Kind, number>` summed over the course's runs (closed + open periods).

- [ ] **Step 1: Failing test** `insights sum the time kinds of every run`.
- [ ] **Step 2:** FAIL. **Step 3:** sum; show under "Time on the course" as `25 min learning · 9 checks · …`.
  **Step 4:** green + screenshot. **Step 5:** commit.
