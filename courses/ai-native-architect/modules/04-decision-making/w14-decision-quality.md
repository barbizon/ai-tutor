# Week 14: Decision quality
## Outcomes
- Record decisions in an ADR that someone else can act on and challenge.
- Compare options with explicit criteria, assumptions and reversibility.
- Make build-vs-buy and uncertain decisions defensibly.
## Key terms (teach before asking)
- **ADR (architecture decision record)**: a short document of one decision: context, options, choice, reasons, consequences. Example: library: "ADR-3: keep Lending and Reports in one app for now".
- **Assumption**: something you believe true but have not proven; mark those that would flip the decision if wrong. Example: library: "fewer than 50 branches" - if 500, the choice changes.
- **Decision matrix**: options scored against weighted criteria; weights come from requirements, and it informs judgment rather than replacing it. Example: library: criteria cost 40%, ops effort 30%, speed 30% scored for three vendors.
- **Build vs buy and total cost of ownership (TCO)**: build only what is core; for the rest compare the full cost over years (licenses, integration, running, exit), not the sticker price. Example: library: buy the email service, build the lending rules.
- **Reversibility (two-way vs one-way door)**: a two-way door is cheap to undo, so decide fast; a one-way door is costly to undo, so decide carefully. Example: library: picking a UI library is two-way; picking a data format for every record is one-way.
- **Spike**: a time-boxed experiment to answer one unknown before committing. Example: library: two days to test whether the vendor API handles 100 req/s.
- **Revisit trigger**: a concrete signal that reopens the decision. Example: library: "revisit when loans exceed 100 per second or the team has more than 10 developers".
- **Cognitive trap**: a bias that distorts decisions, such as novelty bias (new is better), sunk cost (we already spent so much) or resume-driven design. Example: library: keeping a failing vendor because the contract was signed.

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
- **Deliverable**: two ADRs for plausible options on the same problem.
- **Format and size**: two ADRs of about half a page each, using templates/adr.md: title, context, 2-3 options, decision, why, consequences, key assumption, one revisit trigger.
- **Format example (different topic)**: "Decision: keep Lending and Reports in one app. Why: 3 developers, load 5 req/s. Revisit when: two teams need independent deploys".
- **Judged on**: options are compared on stated criteria; assumptions are marked; the revisit trigger is concrete.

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
