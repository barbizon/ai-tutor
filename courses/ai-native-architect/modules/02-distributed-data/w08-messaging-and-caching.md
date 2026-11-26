# Week 8: Messaging and caching
## Outcomes
- Choose delivery guarantees, ordering and retry behavior for a messaging flow.
- Design a payment workflow that survives duplicate requests and partial failure.
- Design a cache with a clear invalidation and failure policy.
## Key terms (teach before asking)
- **Publish-subscribe and consumer group**: a publisher sends an event to a topic and every subscribing group gets a copy; inside one group each message goes to one consumer, which acknowledges (acks) it when done. Example: library: BookBorrowed goes to the email group and the stats group; two email workers split the emails.
- **Dead-letter queue (DLQ)**: a side queue where a message goes after too many failed attempts, so it stops blocking others and can be inspected and replayed. Example: email: an undeliverable address parks in the DLQ after 5 tries.
- **Backoff with jitter**: wait longer after each retry (1 s, 2 s, 4 s) and add a random offset so many clients do not retry together. Example: chat app: reconnect after 1 s +/- 0.3, then 2 s +/- 0.6.
- **Inbox (dedupe table)**: the consumer records each message ID it handled and skips repeats. Example: email: if ID 991 is already in the inbox, do not send the email again.
- **Reconciliation**: a periodic or on-demand job that compares our records with the outside truth (a provider's status lookup) and fixes the differences. Example: parcel shop: nightly job asks the courier for status of every "in transit" parcel.
- **Cache-aside**: read from the cache first; on a miss read the database, then store the result in the cache. Example: library: book details cached by ID; a miss loads from the database.
- **TTL and invalidation**: TTL (time to live) makes a cached value expire on its own; invalidation deletes or updates it when the source changes. Example: library: details expire after 5 min, and are removed at once when a librarian edits the book.
- **Cache stampede**: a popular entry expires and many requests hit the database at once to rebuild it. Example: library: the "new releases" list expires and 5,000 visitors reload it together.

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
- **Deliverable**: a payment workflow design and a cache design for the order-status endpoint.
- **Format and size**: 1-2 pages: (a) a table of persisted payment states with the safe next action for each; (b) 4-6 lines for dedupe (key, store, expiry), retry policy (count, backoff) and reconciliation; (c) the customer message for an unresolved payment, 1-2 sentences; (d) the cache: what is cached, TTL, invalidation trigger, stampede protection and what happens when the cache is down, 4-6 lines.
- **Format example (different topic)**: "State: REFUND_UNKNOWN | next safe action: look up status at the provider, never resend" or "Cache: book details | TTL 5 min | invalidate on edit | if cache down: serve from DB with a request limit".
- **Judged on**: duplicates and unknown outcomes are handled; the customer message is honest; the cache has an invalidation and a failure policy.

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
