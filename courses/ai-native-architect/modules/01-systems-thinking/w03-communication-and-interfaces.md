# Week 3: Communication and interfaces
## Outcomes
- Choose between REST, RPC, events and queues for a given interaction and justify it.
- Write an API contract with versioning and explicit failure semantics.
- Design a workflow where the request path is synchronous and follow-up work is asynchronous.
## Key terms (teach before asking)
- **REST API**: an HTTP interface built around resources (nouns such as /books/7) and verbs (GET, POST, PUT, DELETE); easy to cache and widely understood. Example: library: GET /books/7 reads a book, POST /loans creates a loan.
- **RPC (e.g. gRPC)**: calling a remote function with typed arguments, as if it were local; fast but tied to the schema and to the callee being up. Example: library: borrowBook(memberId, bookId) called by one internal service on another.
- **Command vs event**: a command asks someone to do something and can be refused; an event states a fact that already happened and cannot be refused. Example: chat app: "SendMessage" is a command; "MessageSent" is an event.
- **API contract**: the written agreement of a call: endpoints, request and response schema (the exact fields and types), errors, timeouts, rate limits and owner. Example: library: POST /loans takes {memberId, bookId}, returns 201 {loanId, dueDate} or 409 if already lent.
- **Error model**: the fixed shape and meaning of failures: status code, machine-readable code, message, whether retry is safe. Example: chat app: 429 {"code":"RATE_LIMITED","retryAfter":5} means wait and retry.
- **Breaking vs additive change**: adding an optional field keeps old clients working; removing or renaming a field or changing its meaning breaks them. Versioning (/v1, /v2) lets old clients keep the old shape during a deprecation window. Example: library: adding "coverUrl" is additive; renaming "dueDate" to "returnBy" breaks every client.
- **Webhook**: the server calls a URL the client registered, to tell it that something finished, instead of the client polling. Example: library: the app POSTs to a member's registered URL when a reserved book becomes available.

## Learn
- REST: resources, verbs, status codes, pagination, filtering; good for public, cacheable, uniform APIs.
- RPC (gRPC and similar): typed contracts, efficient internal calls; tighter coupling to the schema and to availability.
- Events and queues: an event states a fact that happened; a command asks for work; a queue buffers and decouples in time.
- Sync vs async: use sync when the caller needs the result to continue; async when work can finish later and freshness is stated.
- Contracts: request and response schema, error model, timeouts, rate limits, who owns the contract.
- Versioning: additive changes are safe, removals and meaning changes are breaking; deprecate with a window; tolerate unknown fields.
- Failure semantics: what a timeout means (unknown, not failed), which calls are safe to retry, idempotency keys for create and pay operations.
- Idempotency key contract: who generates it, how long the server remembers it, what happens on a replay with a different body.
- Async notification flow: persist the order, hand off through an outbox, consumer is idempotent, status endpoint or webhook for the client.
## Worked example idea
`POST /orders` with an `Idempotency-Key`. The API validates, stores the order as PENDING with the key in one transaction, writes an outbox row and returns 202 with the order ID. A worker confirms payment and an event drives the notification. Show a replayed request returning the same order.
## Practice
- **Deliverable**: an API contract and an async notification flow for an order workflow.
- **Format and size**: 1-2 pages: (a) 3-5 endpoints, each with method, path, request and response fields, and its error responses; (b) one versioning rule in a sentence; (c) the idempotency-key rule (who generates it, how long it is remembered, what a replay with a different body returns); (d) a numbered 5-8 step async notification flow; (e) every interaction tagged sync or async with a latency or freshness number.
- **Format example (different topic)**: "POST /loans | body {memberId, bookId} | 201 {loanId, dueDate} | 409 BOOK_ALREADY_LENT | sync, p95 < 300 ms".
- **Judged on**: retry safety and error semantics are explicit; old clients keep working; async handoff is durable and duplicate-safe.

## Evidence
Submit the contract and flow, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- a protocol or messaging choice per interaction tied to coupling, latency and failure behavior;
- a contract with an error model, retry safety and an idempotency rule for create or pay calls;
- a versioning approach that keeps old clients working;
- an async flow with durable handoff and duplicate-safe consumers.
Critical misconceptions that fail the gate:
- treating a timed-out call as a confirmed failure and retrying a non-idempotent operation;
- shipping a breaking contract change with no versioning or migration path;
- assuming events are delivered exactly once and in global order.
## Tutor notes
- Tutor only. If events and commands are blurred, ask: "did something happen, or are you asking someone to do something?"
- If idempotency is vague, ask what the server stores and for how long, and what a replay with a different body returns.
- Do not demand a particular protocol; judge the reasoning.
- Retest with a different domain, for example booking or file processing.
