# Week 2: Boundaries and modularity

## Outcomes
- Choose an architecture style for a given team and load, and justify it with coupling, cohesion and operational cost.
- Draw module boundaries with clear data ownership, and pick sync or async communication per interaction.
- Design a multi-step workflow with external side effects that stays correct through crashes, duplicates and unknown outcomes.

## Learn
- Architecture styles: layered, modular monolith, microservices; coupling, cohesion, dependency direction, encapsulation.
  - Rule of thumb: a small team with modest load does well with a modular monolith. Do not extract a service just because of a bottleneck; check indexes, caching, background jobs, replicas, team and deployment needs first.
- Module boundaries and service ownership:
  - each module owns its data and exposes behavior, never tables; no cross-module table access;
  - cross-module facts travel as explicit calls or events (for example Billing emits PaymentSucceeded, Subscriptions activates and emits SubscriptionActivated, Notifications consumes it);
  - a side concern failing (email) must not roll back the core business action;
  - reporting reads from the owner's API or from a projection it maintains.
- Sync vs async:
  - synchronous when the caller needs the answer now (login); asynchronous when work can finish later (welcome email, reporting);
  - async needs freshness targets, e.g. "reports within 30 s"; backlog = (arrival rate - processing rate) x time, so 100 events/s for 120 s is a 12,000 backlog and equal rates never drain it; catching up needs spare capacity;
  - a stable logical operation ID (e.g. notification ID), an atomic claim, a recovery lease, and provider idempotency or an uncertainty path, because external email can succeed before the local commit.
- Transactional outbox:
  - write business state and an outbox row in one local transaction; a relay publishes the outbox and marks it sent;
  - relay retries mean duplicates, so consumers must be idempotent; eventual consistency is the price.
- Transactions and Saga:
  - a local transaction cannot roll back an external charge;
  - a Saga is a durable workflow of local steps with retries for temporary failures and compensation for permanent ones;
  - a refund is itself an operation that can fail or be unknown.
- Money-movement reference (generic):
  - persist logical purchase, payment and refund operation identities before any external call;
  - distinguish confirmed success, confirmed failure and unknown (a timeout is unknown);
  - reuse a provider-supported idempotency key for the same logical operation within its guarantee window; a provider reference is not automatically an idempotency key, so the contract must say so;
  - reconcile through status lookup, webhooks or safe replay; if no reliable guarantee exists, never blindly retry an ambiguous money movement; use bounded backoff, monitoring and escalation;
  - atomic conditional claim with an affected-row check, e.g. `UPDATE refunds SET status='PROCESSING', owner=:tok, claimed_at=now() WHERE refund_id=:id AND status='REFUND_PENDING'`;
  - lease expiry allows atomic takeover; an ownership token guards local writes; provider idempotency protects the external effect if a stale worker resumes (a lease alone does not stop a stale external call);
  - refund only after a confirmed charge and a permanent activation failure under the stated policy, and track the refund to a confirmed outcome;
  - states: payment pending / unknown / failed; paid-pending-activation; completed; activation failed permanently; refund pending / unknown / refunded; manual intervention. Equivalent models (separate records, persisted step outputs) are valid as long as recovery knows the next safe action;
  - customer messages must reflect unresolved money movement accurately.

## Worked example idea
A subscription purchase: Billing charges, Subscriptions activates, Notifications emails. Walk the happy path, then crash after the charge, then permanent activation failure with a refund that times out. At each step ask what is persisted, what is known, and the next safe action.

## Practice
1. Three developers, six months, 5,000 customers: pick a style and defend it.
2. Draw two alternative decompositions of a subscription product and compare their operational tradeoffs.
3. Classify four interactions as sync or async with freshness numbers, then compute a backlog after a two-minute worker outage.
4. Design the purchase-to-activation workflow with a refund path: states, claim, lease, duplicate-charge protection, crash recovery.

## Evidence
Submit a short artifact (decomposition plus workflow state model), defend at least two tradeoffs, and explain one failure mode.

## Rubric guidance
A strong answer shows:
- a style choice tied to team size, load and operations, with an alternative compared;
- single ownership of data, no direct cross-module table access, async side effects that cannot roll back the core action;
- backlog and freshness arithmetic that is correct and notes that spare capacity is needed to recover;
- outbox or equivalent durable handoff, with idempotent consumers;
- a workflow that persists operation identity first, treats timeouts as unknown, uses a verified idempotency contract, claims atomically with a lease and ownership check, and defines compensation and its own recovery.
Critical misconceptions that fail the gate:
- believing a database transaction can undo an external charge or email;
- blindly retrying an ambiguous money movement with no provider guarantee or reconciliation;
- assuming an atomic claim or lease alone prevents every duplicate external call;
- refunding before the charge is confirmed, or losing track of an unconfirmed refund.

## Tutor notes
- Tutor only. Teach one sub-topic per turn; the order above is the order to teach in. Do not dump the money-movement reference at once.
- Remediation for "atomic claim is enough": ask what happens if the worker calls the provider, then freezes past its lease. The answer is provider idempotency or a status check, not a better lock.
- Accept equivalent designs: persisted step outputs, separate payment and refund tables, or one workflow row. Judge whether recovery knows the next safe action.
- A different safe, justified policy (for example manual review instead of automated reconciliation) satisfies the requirement if the task allows it. Do not add unannounced requirements.
- A timeout is unknown, yet a retry with a stable key can be safe when the provider contract is verified; querying first is not universally required.
- Retest with a fresh scenario (for example a marketplace payout or ticket booking), never the subscription example.
