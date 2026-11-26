# Week 21: Global systems
## Outcomes
- Compare multi-region topologies and choose one for stated recovery and latency goals.
- Handle data residency, replication and failover correctly.
- Plan disaster recovery that is actually tested.
## Key terms (teach before asking)
- **Region**: a geographic cluster of data centers; regions fail independently. Example: cloud: "eu-west" and "us-east".
- **Active-passive**: one region serves, another is a standby that takes over on failure. Example: chat app: Europe serves, a copy sits idle in the US.
- **Active-active**: several regions serve at once; state must be partitioned or conflicts resolved. Example: chat app: EU users to EU, US users to US.
- **Synchronous vs asynchronous replication**: sync waits for the copy before confirming (no loss, slower writes); async confirms first and copies later (fast, may lose recent writes). Example: chat app: async copy lags 2 s, so a crash loses 2 s of messages.
- **Conflict resolution**: what to do when two regions change the same data: last-write-wins (simple, loses one change), versions or CRDTs (merge automatically). Example: two phones rename a contact; last-write-wins keeps one name.
- **Home region**: each user or tenant's data has one region that takes its writes. Example: chat app: a French user's home region is EU.
- **Split-brain**: two regions both think they are the primary and accept writes, so data diverges; prevented by fencing and a single writer. Example: both regions accept the same username.
- **Data residency**: legal or contractual rules on where data may be stored or processed, including backups and logs. Example: "EU customer data stays in the EU."

## Learn
- Why go multi-region: latency, availability beyond one region, data residency and legal rules; the cost and complexity it adds.
- Active-passive: one region serves, another is standby; simpler, failover takes time and may lose recent writes (RPO above zero for async replication).
- Active-active: several regions serve; needs conflict handling or write partitioning by user or tenant; hardest part is state.
- Replication choices: synchronous (no loss, higher write latency) vs asynchronous (lower latency, possible loss); conflict resolution (last-write-wins and its data loss, versions, CRDTs at concept level).
- Latency vs consistency: reads near the user may be stale; route writes to a home region; read-your-writes with sticky routing.
- Failover: detection, DNS or traffic manager cutover, split-brain prevention (fencing, single writer), failback.
- Data residency: where each class of data may live, per-tenant region pinning, what crosses regions (logs, backups, analytics).
- Disaster recovery: RTO and RPO per system, backup strategy, restore drills, runbooks, dependency on shared global services.
- Cost: duplicated capacity, cross-region transfer fees.
## Worked example idea
A SaaS with customers in the EU and the US with residency rules. Compare active-passive per region pair with active-active by tenant home region; trace a regional outage and a stale-read case.
## Practice
- **Deliverable**: a comparison of active-passive and active-active, ending in a recommendation.
- **Format and size**: a table with 2 columns (one per option) and rows: topology, replication, failover steps, RTO, RPO, residency handling, cost; then a 3-line recommendation tied to the stated goals.
- **Format example (different topic)**: "Row: failover steps | Option A: detect, fence the old primary, promote standby, switch DNS (about 10 min)".
- **Judged on**: each row is concrete and numeric where possible; the recommendation follows from goals; split-brain is addressed.

## Evidence
Submit the comparison, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- the topology tied to stated RTO, RPO, latency and residency requirements;
- a single-writer or conflict strategy for every piece of replicated state;
- a failover sequence that prevents split-brain;
- restore and failover that are rehearsed, with cost acknowledged.
Critical misconceptions that fail the gate:
- active-active with concurrent writes to the same data and no conflict strategy;
- claiming zero data loss with asynchronous replication;
- ignoring residency rules for logs or backups holding personal data.
## Tutor notes
- Tutor only. If conflict handling is skipped, ask what happens when the same record is edited in two regions at once.
- Do not require specific cloud products.
- Retest with a different product, for example a chat service or a financial ledger.
