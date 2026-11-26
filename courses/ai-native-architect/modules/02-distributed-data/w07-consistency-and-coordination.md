# Week 7: Consistency and coordination
## Outcomes
- State the invariants a system must keep and the consistency each one needs.
- Use CAP correctly, within its narrow scope.
- Choose between local transactions, distributed transactions and compensation.
## Learn
- Invariants first: what must never be false (no oversell, balance never negative, one active subscription per user).
- CAP in its proper scope: during a network partition a system chooses between consistency and availability; it is not a three-way menu and says nothing about normal operation.
- Linearizability vs eventual consistency; the middle ground: read-your-writes, monotonic reads, causal ordering.
- Consensus concepts: leader election, quorums, why majority quorums tolerate minority failure; Raft and Paxos at concept level only.
- Distributed locks and leases; fencing tokens, because a paused holder can still act after expiry.
- Distributed transactions: two-phase commit and its blocking behavior; why many systems prefer Saga with compensation.
- Clock issues: clocks drift, so use logical ordering or database-assigned versions for correctness.
- Per-invariant decision: which need strong consistency (money, stock) and which tolerate staleness (counters, feeds).
## Worked example idea
A marketplace with Orders, Inventory and Payments. List invariants, mark which cross a service boundary, and choose for each: single-owner transaction, reservation with expiry, or Saga.
## Practice
Specify the invariants and the consistency needed for each across three services, then say what happens to each during a network partition.
## Evidence
Submit the invariant table, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- invariants stated precisely before any mechanism is chosen;
- different consistency levels for different data, with reasons;
- CAP applied only to partition behavior;
- a fencing or version check wherever a lock or lease is used;
- a coordination choice (single owner, 2PC, Saga) matched to cost and failure modes.
Critical misconceptions that fail the gate:
- "pick two of three" CAP reasoning applied to normal operation;
- trusting a lock or lease alone to protect an external effect;
- using wall-clock time to order concurrent writes where correctness depends on it.
## Tutor notes
- Tutor only. If CAP is garbled, ask: "what does your system do on a request while the nodes cannot talk to each other?"
- Do not require quorum math; the concept is enough unless the learner raises it.
- Retest with a different domain, for example booking with holds or a shared wallet.
