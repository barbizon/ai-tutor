# Week 6: Storage and transactions
## Outcomes
- Choose storage for a workload and defend it against alternatives.
- Design a relational model, indexes and transaction boundaries.
- Explain isolation anomalies, replication lag and sharding consequences.
## Key terms (teach before asking)
- **Table, primary key, foreign key**: a table holds rows of one entity; the primary key identifies a row; a foreign key points at a row in another table. Example: library: books(id PK), loans(id PK, book_id FK, member_id FK).
- **Normalization vs denormalization**: normalization stores each fact once to avoid contradictions; denormalizing copies data on purpose to read faster. Example: library: member name stored once in members; copied into a report table only for speed.
- **Index**: an extra sorted structure that makes lookups on a column fast, at the cost of slower writes and more space; a composite index covers several columns in order. Example: library: index on loans(member_id, due_date) speeds "my loans by due date", slows every insert a little.
- **Access pattern**: the exact questions and writes the app will make most often; storage is chosen from it. Example: library: "find by ISBN" (key lookup) versus "search by any word" (search engine).
- **Transaction and ACID**: a transaction groups changes so all happen or none (atomic), leaving valid data (consistent), unaffected by others in flight (isolated) and surviving crashes (durable). Example: bank transfer: debit and credit commit together or not at all.
- **Lost update**: two sessions read the same value, both write, and one write silently disappears. Example: library: two clerks both read "copies = 1" and both lend it. Fix: `UPDATE ... SET copies=copies-1 WHERE id=7 AND copies>=1` and check the row count.
- **Replica and replication lag**: a follower copy of the database used for reads; it trails the leader by a short delay, so a read right after a write may miss it. Example: chat app: you post, refresh, and the post is missing because the read hit a lagging replica.
- **Sharding and shard key**: splitting data across servers by a key; a poor key creates a hot shard that gets most of the traffic. Example: chat app: shard by user ID spreads load; shard by country puts one big country on one server.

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
- **Deliverable**: storage choices, a schema, indexes and an order-placement transaction for orders, catalog and sessions.
- **Format and size**: (a) one line per data set: store type | why from its access pattern | alternative rejected; (b) 3-5 tables with columns and keys; (c) one index per hot query (3), each with the query it serves and its write cost; (d) the order-placement transaction as 4-6 numbered steps showing how stock is protected from lost updates.
- **Format example (different topic)**: "Data: user sessions | key-value store | read and written by ID on every request, no joins | rejected: SQL (needless overhead)" or "Index: loans(member_id, due_date) | serves 'my loans by due date' | cost: slower inserts".
- **Judged on**: stores follow access patterns; indexes match queries; the transaction is short and handles concurrency.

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
