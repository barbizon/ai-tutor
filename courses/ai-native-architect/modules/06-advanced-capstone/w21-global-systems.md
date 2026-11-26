# Week 21: Global systems
## Outcomes
- Compare multi-region topologies and choose one for stated recovery and latency goals.
- Handle data residency, replication and failover correctly.
- Plan disaster recovery that is actually tested.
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
Compare active-passive and active-active for a given product: topology, replication, failover steps, RTO and RPO, residency handling and cost, then recommend one.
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
