# Syllabus Player — Design

Date: 2026-11-26 · Status: approved by owner in conversation ("yes, make a fix")
Extends `2026-11-26-ai-tutor-platform-design.md`.

## 1. Why

The course must follow a written syllabus; the AI is a guide, not the core.
Main reason (owner): **keep the learner on the course** — an AI that generates
everything on the fly drifts into endless conversations. Secondary: fewer tokens
and the same course for every learner, without lowering educational quality.

Anti-goal: a learner chatting with the tutor for a long time without moving
through the syllabus — a failure even if every answer is good.

## 2. Approaches considered

- A. AI reads the written steps out in order — small change, but every step still
  costs output tokens and the AI can still drift.
- **B. App plays the written steps; AI is called only for judgement — CHOSEN.**
- (Status quo) AI improvises from lesson outlines — the cause of drift.

## 3. Lesson = ordered steps

Each lesson may have `<lesson>.steps.yaml` next to its `.md`. Step types:

| type | content | who handles it |
|---|---|---|
| `explain` | markdown body; optional `term` (a Key term name) | app shows; skipped if the learner marked the term known |
| `example` | markdown body | app shows |
| `choice` | question, options (key+text), answer key, `why` text; optional `reason: true` | app checks; with `reason`, the learner adds a reason that the AI comments on (ungraded) |
| `short` | question, accepted answers (strings, or number + tolerance), `why` | app checks |
| `open` | task (deliverable / format / format example / judged on), `kind` practice\|assessment, `gate` bool, rubric items {name, max, guidance}, `variants` [{id, scenario}], tutor-only `notes` | AI grades against the written rubric |

The lesson `.md` keeps Outcomes, Key terms and Tutor notes (context for the AI).
Lessons without a steps file keep the current AI-led chat (fallback until the
course builder generates steps for every lesson).

## 4. When the AI is called (bounded threads)

Every AI conversation is a **thread attached to one step**, in a fresh, small
CLI session (rules for that mode + tutor persona + the step + rubric + learner
notes + the answer; no course outline, no other lessons).

- **Grade** (open step answered): app publishes the step's rubric itself; the AI
  must grade with `record_grade`, give feedback with every deduction, then may
  ask up to 2 follow-up "why / what breaks" questions.
- **Ask the tutor** (button on any step): questions about this step.
- **Explain differently** (button on explain/example): one alternative explanation.
- **Reason comment** (choice with `reason`).

Focus, not limits (owner): on-topic conversation about the current step may go
on as long as the learner wants — that is learning. Off-topic tangents (e.g.
food in the middle of a capacity lesson) get one line and are parked with
`park_question` on a "Later" list; topics of a later lesson are parked for that
lesson. Every reply steers back toward the step's goal and offers choices that
lead back to the lesson. There is no free-form chat outside steps.

## 5. Progress, gates, retests

- The player tracks the step index per lesson; explain/example need "Next";
  choice/short need an answer (wrong → `why` shown, then continue);
  open steps need a grade.
- Gated assessment `open` step: pass mark + no critical misconception (existing
  rules). Fail → AI remediation inside the thread, then a retry uses the next
  written `variant`; only if variants run out may the AI write a new scenario
  (logged as a generated variant).
- After the last step with the gate passed, the app advances automatically and
  writes the lesson recap from data (scores, deductions, known terms) — no AI call.
- Corrections, grade corrections and generated variants go to the correction log.

## 6. Tokens

Explain/example/choice/short: 0 tokens. AI threads carry ~2–3k context instead
of ~8–9k per message today (estimate, to be measured).

## 7. Calls made by the designer

- YAML steps file per lesson (easy for the AI course builder to generate and
  for the validator to check); markdown inside step bodies.
- Thread limit 3 learner messages; follow-ups max 2.
- Recap from data, not AI.
- Week 1 of ai-native-architect is written in full first to try the player.
