# Week 8: Messaging and caching
## Outcomes
- Choose delivery guarantees, ordering and retry behavior for a messaging flow.
- Design a payment workflow that survives duplicate requests and partial failure.
- Design a cache with a clear invalidation and failure policy.
## Learn
- Queues and logs: point-to-point vs publish-subscribe, consumer groups, acknowledgements.
- Delivery guarantees: at-most-once, at-least-once, "exactly-once" as at-least-once plus idempotent processing.
- Transactional outbox and inbox (dedupe table) for reliable handoff.
- Idempotency: stable operation identity, dedupe store with expiry, provider idempotency contract; a reference ID is not automatically an idempotency key.
- Retries: bounded, exponential backoff with jitter; dead-letter queue and a replay path; poison messages.
- Ordering: per-key ordering through partitioning; global ordering is rarely worth its cost; handle out-of-order events with versions.
- Backpressure: bounded queues, consumer lag as a signal, load shedding.
- Caching: cache-aside, write-through, write-back; TTL, explicit invalidation, stampede protection; stale reads and cold-start load on the database.
- Cache failure policy: when the cache is down, does the system degrade or overload the database?
## Worked example idea
Payment flow: client sends `POST /payments` with an idempotency key; the server stores the payment as PENDING before calling the provider, treats a timeout as unknown, and reconciles by status lookup. Then show duplicate client requests and a crash after the provider charged.
## Practice
Design a payment workflow resilient to duplicate requests and partial failure: persisted states, dedupe, retry policy, reconciliation and the customer message for an unresolved payment. Add a cache for the order-status endpoint and define its invalidation.
## Evidence
Submit the workflow and cache design, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- operation identity persisted before the external call and used for dedupe;
- timeout treated as unknown with a lookup, webhook or verified-key replay path;
- bounded retries with jitter, a dead-letter path and monitoring;
- an ordering approach limited to what the business needs;
- a cache with a stated freshness, invalidation rule and behavior when it fails.
Critical misconceptions that fail the gate:
- retrying a charge on timeout with no idempotency guarantee or lookup;
- claiming exactly-once delivery without idempotent consumers;
- a cache that becomes the only source of truth for money or stock.
## Tutor notes
- Tutor only. If outbox and inbox blur, separate them: outbox protects publishing, inbox protects consuming.
- If the learner over-requires reconciliation, accept a justified alternative such as manual review under low volume.
- Reference the Week 2 money-movement material; do not re-teach it from zero.
- Retest with a different workflow, for example payout to sellers or gift-card redemption.
