# Week 15: Evolution and migration
## Outcomes
- Plan a migration away from a tightly coupled system with safe, reversible steps.
- Use expand-contract for schema and API changes.
- Manage technical debt as a prioritized, explicit choice.
## Key terms (teach before asking)
- **Technical debt**: a shortcut that saves time now and costs extra later; the extra cost is its interest. Example: library: copy-pasted fine rules in three places, each change made three times.
- **Strangler pattern**: put a facade in front of the old system and move one capability at a time to the new one until the old can be removed. Example: library: route "renewals" to the new service, leave the rest on the old app.
- **Backward and forward compatibility**: backward: new code works with old data or clients; forward: old code tolerates new data. Both are needed during a gradual rollout. Example: library: the new app reads old loan records; the old app ignores a new optional field.
- **Expand-contract**: change a schema or API in safe steps: add the new, write both, backfill, switch reads, stop the old, remove it. Example: library: add due_date_utc, write both columns, copy history, read the new, drop the old.
- **Backfill**: copying historical data into the new structure, with a check that it matches. Example: library: fill due_date_utc for 2 million old loans.
- **Dual write**: writing to old and new stores at once; risky because one can succeed while the other fails, so they drift apart. Example: library: loan saved in the old database but not in the new.
- **Shadow read**: reading from the new system in parallel with the old, only to compare results, without using them. Example: library: new service computes fines silently; mismatches are logged.
- **Cutover criteria**: written, measurable conditions agreed before starting that decide when traffic moves. Example: library: "fines match for 99.99% of 1 million shadow reads, errors under 0.1%".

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
- **Deliverable**: a migration plan from a tightly coupled legacy system.
- **Format and size**: a table of 4-6 ordered slices: slice | compatibility approach | schema steps (expand-contract) | rollout (flag, canary %, tenant) | cutover criteria | rollback; above it 2 lines on why not a big-bang rewrite.
- **Format example (different topic)**: "Slice 1: renewals | facade routes to new service | add due_date_utc, dual write | 5% of members | fine parity 99.99% | flip flag back".
- **Judged on**: slices are small and reversible; each has measurable cutover criteria and a rollback.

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
