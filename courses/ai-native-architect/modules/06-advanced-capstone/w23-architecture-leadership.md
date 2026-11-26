# Week 23: Architecture leadership
## Outcomes
- Run a design review that improves the design and keeps the team engaged.
- Set standards and governance that teams adopt rather than avoid.
- Influence decisions without formal authority.
## Key terms (teach before asking)
- **Design review facilitation**: the facilitator prepares, sets criteria up front, keeps the meeting on topic, records outcomes and owners. Example: a reviewer opens with: "we judge against the three agreed criteria".
- **Goals vs positions**: a position is what someone demands; the goal is why they want it; resolve conflicts at the goal level. Example: "use queue X" (position) vs "we need to be on-call-friendly" (goal).
- **Decision rights (RACI, decision log)**: who decides, who is consulted, who is informed, written down, with decisions logged. Example: a table: tech lead decides, ops consulted.
- **Disagree and commit**: once decided, people who disagreed still support the decision and the disagreement is recorded. Example: "I preferred B, but we go with A."
- **Guardrail and paved road**: a guardrail is a light check that blocks the dangerous; a paved road is a ready-made easy path that teams choose voluntarily. Example: a project template with logging and auth already wired.
- **Time-boxed pilot**: a small trial with a set end date and success criteria used to settle a disagreement about the future. Example: two weeks, one team, measure operational effort.

## Learn
- Review practices: read before the meeting, criteria agreed up front (use templates/design-review-checklist.md), findings graded by severity, decisions and owners recorded.
- Facilitating conflict: separate goals from positions, find the shared constraint, make tradeoffs visible, time-box and decide who decides.
- Decision rights: who decides what (RACI or a decision log); disagree-and-commit once decided.
- Governance that works: lightweight, early, advisory-first guardrails; paved roads that make the right way the easy way; exceptions with an owner and an expiry.
- Standards: write down why, include examples, measure adoption, retire standards that no longer help.
- Mentoring: ask questions before giving answers, review decisions not only code, grow others' judgment, give feedback on reasoning.
- Influence without authority: build trust through useful work, bring data, propose small experiments, make allies early, credit others.
- Communicating bad news early: risks, slips and incidents, with options.
- Avoiding the ivory tower: stay close to code, production and on-call reality.

## Worked example idea
Two teams want different messaging stacks. Walk through preparing the review, surfacing the real constraint (operational skills), proposing a time-boxed pilot, recording the decision and the revisit trigger.
## Practice
- **Deliverable**: review notes and a decision record from a mock design review you lead.
- **Format and size**: half a page: an opening script (3-4 lines naming goals, criteria, decision owner); 2-3 findings with severity; the conflict as goals vs positions (3 lines); the decision record: decision, owner, pilot or revisit trigger, one line.
- **Format example (different topic)**: "Opening: 'We have 30 minutes; we judge cost, speed, risk; Sam decides.' Decision: 4-week pilot of option A, revisit if on-call pages exceed 5/week".
- **Judged on**: the review stays on criteria, the conflict is resolved at the goal level, and the outcome is recorded.

## Evidence
Submit the review notes and decision record, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- a structured review with severity-graded findings and a clear decision;
- conflict resolved through the underlying goals and visible tradeoffs;
- governance proposed as enabling guardrails with ownership and exceptions;
- respectful, evidence-based influence, and a record of what was decided and why.
Critical misconceptions that fail the gate:
- approving or waving through a design with an unresolved critical security or data-loss risk to keep the peace;
- governance by mandate with no rationale, owner or exception path.
## Tutor notes
- Tutor only. Play the stakeholders realistically, escalate the conflict once, and check that the learner does not simply side with the loudest.
- If the learner argues from authority, ask what evidence would convince a skeptic.
- Retest with a different disagreement, for example build vs buy or monolith vs services.
