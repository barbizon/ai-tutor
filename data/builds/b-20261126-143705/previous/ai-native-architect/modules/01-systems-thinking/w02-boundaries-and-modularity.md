# Week 2: Boundaries and modularity

## Outcomes
- Choose an architecture style for a given team and load, and justify it with coupling, cohesion and operational cost.
- Draw module boundaries with clear data ownership, and pick sync or async communication per interaction.
- Design a multi-step workflow with external side effects that stays correct through crashes, duplicates and unknown outcomes.

## Key terms (teach before asking)
- **Modular monolith vs microservices**: a monolith is one deployable program, modular when split into strict internal modules; microservices are many separately deployed programs talking over the network. Example: bookshop: catalog, cart and billing as three modules in one app, versus three apps with their own servers.
- **Coupling vs cohesion**: coupling is how much one part depends on another's insides (bad when high); cohesion is how well one part's contents belong together (good when high). Example: library: a "fines" module that reads the "loans" tables directly is tightly coupled; one that asks loans for "overdue days" is not.
- **Data ownership**: every piece of data is written by exactly one module, which exposes behavior (calls), never its tables. Example: library: only Loans writes the loans table; Reports must ask Loans or keep its own copy fed by Loans' events.
- **Transactional outbox**: write the business change and an "event to send" row in one local transaction (an all-or-nothing database change), then a relay publishes the row later. An event is a fact that already happened, such as "BookBorrowed". Example: library: borrowing a book saves the loan and a BookBorrowed outbox row together; a relay sends it to the email module.
- **Saga and compensation**: a saga is a multi-step workflow made of local steps; if a later step fails permanently, a compensation (a new step) undoes an earlier one, e.g. a refund. Example: trip booking: flight booked, hotel fails permanently, so the flight is cancelled by a compensating step.
- **Lease**: a time-limited claim on a job: if the owner stalls past expiry, another worker may take over. Example: print queue: a worker holds job 7 for 60 s; no heartbeat, so the lease expires and another worker takes it.
- **Idempotency key**: a unique ID sent with a request so the receiver recognises a repeat and returns the first result instead of acting again. Example: library kiosk: borrow request with key K1 sent twice (network retry) creates one loan.
- **Freshness target**: how old data may be when someone reads it, stated as a number. Example: library: "the overdue report may lag loans by up to 30 seconds."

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
- **Deliverable**: a short design packet answering four prompts (below), 1-2 pages total.
- **Format and size**: (1) Style choice: 3-5 sentences naming the style, tied to team, load and ops cost. (2) Two alternative decompositions of a subscription product: a list of modules and the data each owns, plus 3-4 lines comparing operational tradeoffs. (3) Four interactions each tagged sync or async with a freshness number, plus one backlog calculation after a two-minute worker outage (show arrival rate, processing rate, arithmetic). (4) A purchase-to-activation workflow with a refund path: a table of states and a numbered step list covering claim, lease, duplicate-charge protection and crash recovery.
- **Format example (different topic)**: "Interaction: cart total shown at checkout | sync | needs answer now, < 300 ms" or "State: ORDER_PAID_PENDING_SHIPMENT -> next safe action: retry shipping with the same operation ID".
- **Judged on**: each choice is justified by team, load and failure behavior; timeouts are treated as unknown; every state has a next safe action.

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
