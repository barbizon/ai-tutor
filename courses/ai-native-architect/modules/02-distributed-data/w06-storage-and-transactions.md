# Week 6: Storage and transactions
## Outcomes
- Choose storage for a workload and defend it against alternatives.
- Design a relational model, indexes and transaction boundaries.
- Explain isolation anomalies, replication lag and sharding consequences.
## Learn
- Relational modeling: entities, keys, normalization and when to denormalize deliberately.
- Indexes: B-tree basics, composite index order, covering indexes, write cost, how to read a query plan.
- SQL vs NoSQL: access patterns, consistency needs, query flexibility, operational cost; key-value, document, wide-column, search.
- ACID: atomicity, consistency, isolation, durability, each in one sentence.
- Isolation levels: read committed, repeatable read, serializable; anomalies such as lost update, write skew, phantom reads.
- Preventing lost updates: conditional update, optimistic version column, `SELECT ... FOR UPDATE`, unique constraints.
- Replication: leader-follower, replication lag and read-your-writes problems.
- Sharding: shard key choice, hot shards, cross-shard queries and transactions; shard only when a single node cannot cope.
- Transaction scope: keep transactions short and never hold one open across a network call.
## Worked example idea
Stock decrement for an order. Show a lost update with two concurrent reads, then fix it with a conditional update (`WHERE stock >= :qty`) and check affected rows.
## Practice
Choose storage for orders, catalog and sessions. Design the main tables, the indexes for the three hottest queries, and the transaction for placing an order.
## Evidence
Submit the storage choices and schema, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- each store chosen from access pattern and consistency need, with an alternative compared;
- indexes that match the queries and an honest note of their write cost;
- a transaction that is short, protects the invariant, and handles concurrency explicitly;
- awareness of replica lag or shard hot spots where they apply.
Critical misconceptions that fail the gate:
- read-then-write on shared state with no concurrency control;
- holding a database transaction open across an external call;
- sharding or choosing NoSQL by default, without a stated reason from the workload.
## Tutor notes
- Tutor only. For isolation anomalies, use a two-column timeline of two sessions rather than definitions.
- If indexes are over-applied, ask what each one costs on every insert.
- Do not require a specific database product or exact SQL; equivalent mechanisms count.
- Retest with a different domain, for example seat reservation or wallet balances.
