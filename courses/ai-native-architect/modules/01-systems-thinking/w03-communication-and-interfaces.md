# Week 3: Communication and interfaces
## Outcomes
- Choose between REST, RPC, events and queues for a given interaction and justify it.
- Write an API contract with versioning and explicit failure semantics.
- Design a workflow where the request path is synchronous and follow-up work is asynchronous.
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
Design an order workflow with an API contract (endpoints, schemas, errors, versioning rule) and an async notification flow. Mark each interaction sync or async and give its freshness or latency target.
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
