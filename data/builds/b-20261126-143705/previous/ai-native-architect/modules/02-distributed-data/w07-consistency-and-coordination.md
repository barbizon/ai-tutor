# Week 7: Consistency and coordination
## Outcomes
- State the invariants a system must keep and the consistency each one needs.
- Use CAP correctly, within its narrow scope.
- Choose between local transactions, distributed transactions and compensation.
## Key terms (teach before asking)
- **Network partition**: a failure where two parts of a system are both running but cannot talk to each other. Example: chat app: servers in two data centers lose the link between them.
- **CAP (consistency vs availability)**: during a partition you must choose: refuse some requests to stay correct, or keep answering and risk stale or conflicting data. It says nothing about normal operation. Example: chat app: during a partition, show possibly old messages (available) or show an error (consistent).
- **Strong vs eventual consistency**: strong (linearizable): every read sees the latest write; eventual: replicas agree only after a delay. Example: chat app: strong = everyone sees a deleted message vanish at once; eventual = it disappears from some phones a few seconds later.
- **Read-your-writes**: a middle ground: you always see your own recent changes, even if others see them later. Example: chat app: you rename your profile and never see the old name yourself.
- **Quorum**: a majority of nodes (e.g. 3 of 5) that must agree, so the system tolerates a minority failing and two sides cannot both decide. Example: chat app: a message counts as saved once 3 of 5 servers store it.
- **Fencing token**: a number that rises with each lock grant; the resource rejects actions with an older number, blocking a paused ex-holder. Example: print queue: worker A (token 7) freezes, B takes over (token 8); A wakes and its write with 7 is refused.
- **Two-phase commit (2PC)**: a coordinator asks all participants to prepare, then to commit; it is all-or-nothing but blocks if the coordinator fails. Example: two banks: both say "ready", then both commit; if the coordinator vanishes, both wait holding locks.
- **Reservation with expiry**: hold a resource for a short time instead of taking it forever, releasing it automatically if not confirmed. Example: cinema: seat held 10 minutes during checkout, then freed.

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
- **Deliverable**: an invariant table for a three-service system (Orders, Inventory, Payments) with partition behavior.
- **Format and size**: a table with 4-6 rows: invariant | which services it spans | consistency needed (strong or eventual, one line why) | mechanism (single-owner transaction, reservation, or saga) | what happens during a network partition.
- **Format example (different topic)**: "No seat sold twice | Booking only | strong | single database transaction | refuse sales if the leader is unreachable".
- **Judged on**: each invariant has a justified consistency level and a stated partition behavior; strong consistency is used only where it matters.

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
