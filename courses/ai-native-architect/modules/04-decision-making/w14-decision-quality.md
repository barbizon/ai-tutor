# Week 14: Decision quality
## Outcomes
- Record decisions in an ADR that someone else can act on and challenge.
- Compare options with explicit criteria, assumptions and reversibility.
- Make build-vs-buy and uncertain decisions defensibly.
## Learn
- ADR structure: title, status, date, context, constraints, options considered, decision, why, consequences, risks, revisit trigger (see templates/adr.md).
- Explicit assumptions: write them down and mark which, if wrong, would change the decision.
- Decision matrices: weighted criteria; weights come from requirements, and the matrix informs the decision rather than replacing judgment.
- Build vs buy: core vs generic capability, total cost of ownership, vendor risk, exit cost, integration effort.
- Reversibility: two-way doors decide fast, one-way doors decide carefully; prefer options that keep choices open.
- Uncertainty: spikes and prototypes, time-boxed experiments, decision deadlines ("last responsible moment").
- Cognitive traps: novelty bias, resume-driven design, sunk cost, groupthink.
- Revisit triggers: concrete signals (load, cost, team size) that reopen the decision.
- Communicating a decision: lead with the decision, then the reasons and the tradeoffs accepted.
## Worked example idea
Message broker choice for an order platform: managed queue vs self-hosted broker vs database-backed queue. Show criteria, a scored matrix, the assumption that would flip the choice, and the resulting ADR.
## Practice
Write two ADRs comparing plausible architecture options for the same problem (for example modular monolith vs services, or build vs buy for notifications), each with a revisit trigger.
## Evidence
Submit both ADRs, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- real alternatives (not strawmen), compared on criteria tied to the requirements;
- assumptions listed and the decision's sensitivity to them;
- consequences and risks accepted, including costs of the chosen option;
- reversibility discussed and a concrete revisit trigger.
Critical misconceptions that fail the gate:
- an ADR that records a conclusion with no alternatives or reasons;
- choosing a technology on popularity alone for a correctness-critical component.
## Tutor notes
- Tutor only. If options are strawmen, ask: "who would argue for the option you rejected, and what would they say?"
- If the matrix drives the answer mechanically, change one weight and ask whether the decision still feels right.
- Retest with a different decision, for example a database or an authentication approach.
