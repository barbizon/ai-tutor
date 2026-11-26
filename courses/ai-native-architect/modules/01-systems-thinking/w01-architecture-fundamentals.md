# Week 1: Architecture fundamentals

## Outcomes
- Turn a vague product idea into measurable functional and nonfunctional requirements, constraints and success criteria.
- Do back-of-envelope capacity and SLA arithmetic and state the assumptions behind it.
- Design a reliable asynchronous pipeline that stays correct under duplicates, crashes and retries.

## Learn
- Functional vs nonfunctional requirements; constraints (budget, team, deadline, compliance); quality attributes.
- Latency, throughput, availability, concurrency, capacity; peak vs average; defining success as a number (e.g. "p95 < 200 ms at 5,000 req/s").
- Requirements discovery: ask who, how many, how fast, how reliable, what is the cost of failure.
- Reliability building blocks: durable queue, retry, dead-letter queue, reconcile job, autoscaling delay, cost and SLA.
- Idempotency: at-least-once delivery means duplicates happen, so processing must be safe to repeat.
- Atomic claim: concurrent workers take a job with a conditional update (`UPDATE ... WHERE id=? AND status='QUEUED'`) and check the affected row count.
- Capacity arithmetic (state assumptions; separate peak from average):
  - 100 arrivals/min and 10 processed/min for 10 min gives a backlog of 900; if arrivals stop it takes 90 min to drain.
  - 100 simultaneous videos, 2 min each, 10 workers: 20 min. With 50 warm workers: 4 min.
  - If every worker needs 3 min to start and the target is 5 min, 100 cold workers are needed.
- SLA arithmetic: "95% playable within 5 min after upload completes". 19,100 of 20,000 within 5 min = 95.5%, passes. Late and failed items both count as misses.

## Worked example idea
Video upload and transcoding system.
1. Create a record and a presigned upload URL; the client uploads straight to the object store.
2. Verify upload completion, persist status, put a job on a durable queue.
3. Transcode workers claim jobs atomically, write output, mark the video playable.
4. Failures: bounded retries, then dead-letter; a reconcile job finds stuck records.
Walk through what is persisted at each step and what a duplicate message does.

## Practice
Turn a vague online-ordering idea into a prioritized requirements document with measurable SLO candidates. Then
add one concurrency scenario: two workers receive the same job. Say what is persisted, what can fail, which
invariant must hold, and what the safe next action is.

## Evidence
Submit a short requirements artifact, defend at least two tradeoffs, and explain one failure mode.

## Rubric guidance
A strong answer shows:
- requirements that are measurable, prioritized and separated into functional, nonfunctional and constraints;
- assumptions stated before numbers are used, with peak and average distinguished and arithmetic that is correct;
- duplicate-safe processing (idempotent step, atomic claim or conditional update, valid-output check) and a path for retries, dead letters and reconciliation;
- a tradeoff defended with a reason (cost vs latency, warm vs cold capacity), and one concrete failure mode with its recovery.
Critical misconceptions that fail the gate:
- assuming a queue gives exactly-once processing, so no duplicate handling is needed;
- treating "scalable" or "fast" as a requirement without a number;
- letting two concurrent workers process the same item with no claim or conditional update.

## Tutor notes
- Tutor only. If idempotency is weak, drill: "the same message arrives twice; what is written the second time?" Use a tiny example (mark video playable) before the full pipeline.
- If capacity arithmetic is weak, restart with one queue: arrival rate, service rate, difference per minute, then backlog and drain time.
- If the SLA is miscomputed, ask which items count as misses; late and failed ones both do, and the denominator is all eligible uploads.
- Do not require specific infrastructure names; equivalent mechanisms (conditional write, lock row, unique constraint) are fine.
- Retest with a different domain (for example image processing or report generation), not the video example.
