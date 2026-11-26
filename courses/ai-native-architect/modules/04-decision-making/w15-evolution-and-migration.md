# Week 15: Evolution and migration
## Outcomes
- Plan a migration away from a tightly coupled system with safe, reversible steps.
- Use expand-contract for schema and API changes.
- Manage technical debt as a prioritized, explicit choice.
## Learn
- Technical debt: deliberate vs accidental; interest is the ongoing cost; prioritize by cost of delay and risk, not by annoyance.
- Strangler pattern: route traffic through a facade and move one capability at a time; the old system shrinks until it can be removed.
- Compatibility: backward and forward compatibility, consumer-driven contracts, tolerant readers.
- Expand-contract for databases: add new structure, write to both, backfill, switch reads, stop writing old, remove old; each step deployable and reversible.
- Data migration: dual write risks, change data capture, backfill with verification, comparison of old and new results (shadow reads).
- Rollout: feature flags, canary percentages, per-tenant cutover, a clear rollback at each step.
- Cutover criteria: written, measurable (error rate, parity of results), agreed before starting.
- Avoiding a big-bang rewrite: why it stalls, and what a thin first slice proves.
- Migration risks: data divergence, performance regression, a long period of two systems to operate.
## Worked example idea
Splitting a billing module out of a monolith: introduce an interface inside the monolith, route through it, move the data with expand-contract, shadow-read, cut over by tenant, delete the old code.
## Practice
Plan a safe migration from a tightly coupled legacy system: slices in order, the compatibility approach, schema steps, rollout, cutover criteria and rollback for each step.
## Evidence
Submit the plan, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- small slices that each ship and can be rolled back;
- a compatibility approach so old and new run side by side;
- expand-contract applied in the correct order with a verification step;
- measurable cutover criteria and a plan for the period when both systems run.
Critical misconceptions that fail the gate:
- a destructive schema change deployed in a single step with no way back;
- dual writes assumed to stay consistent with no verification or repair.
## Tutor notes
- Tutor only. If the learner plans a rewrite, ask what the first thing is that reaches production and how it is undone.
- For expand-contract, have the learner list the order of three deploys and what each deploy can safely run against.
- Retest with a different migration, for example moving to a new payment provider or splitting a database.
