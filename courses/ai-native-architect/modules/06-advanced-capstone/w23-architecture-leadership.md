# Week 23: Architecture leadership
## Outcomes
- Run a design review that improves the design and keeps the team engaged.
- Set standards and governance that teams adopt rather than avoid.
- Influence decisions without formal authority.
## Learn
- Review practices: read before the meeting, criteria agreed up front (use templates/design-review-checklist.md), findings graded by severity, decisions and owners recorded.
- Facilitating conflict: separate goals from positions, find the shared constraint, make tradeoffs visible, time-box and decide who decides.
- Governance that works: lightweight, early, advisory-first guardrails; paved roads that make the right way the easy way; exceptions with an owner and an expiry.
- Standards: write down why, include examples, measure adoption, retire standards that no longer help.
- Mentoring: ask questions before giving answers, review decisions not only code, grow others' judgment, give feedback on reasoning.
- Influence without authority: build trust through useful work, bring data, propose small experiments, make allies early, credit others.
- Decision rights: who decides what (RACI or a decision log); disagree-and-commit once decided.
- Communicating bad news early: risks, slips and incidents, with options.
- Avoiding the ivory tower: stay close to code, production and on-call reality.
## Worked example idea
Two teams want different messaging stacks. Walk through preparing the review, surfacing the real constraint (operational skills), proposing a time-boxed pilot, recording the decision and the revisit trigger.
## Practice
Lead a mock design review: the tutor plays stakeholders with conflicting goals (speed, cost, risk). Open the review, keep it on track, resolve the conflict and record the outcome.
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
