# Week 5: Networking and performance
## Outcomes
- Trace a request through DNS, TCP, TLS, load balancer and application, and say where time goes.
- Build a latency budget and set timeouts that fit it.
- Size connection pools and explain what happens when they are exhausted.
## Learn
- DNS: resolution, TTL, caching, and why DNS changes are slow to take effect.
- HTTP: versions (1.1 keep-alive, 2 multiplexing), headers, caching headers, status classes.
- TCP: handshake, slow start, retransmits; TLS: handshake cost, session resumption, termination point.
- Load balancing: L4 vs L7, algorithms (round robin, least connections), health checks, connection draining.
- Latency budget: end-to-end target split across hops; p50 vs p95 vs p99; tail latency compounds across sequential calls.
- Timeouts: every outbound call has one, shorter than the caller's own deadline; propagate deadlines.
- Connection pools: pool size vs database and downstream limits; a full pool turns slowness into queueing and then failure.
- Little's law as a sizing tool: concurrent requests = arrival rate x latency.
- Diagnosis method: measure first (traces, timings per hop), then change one thing.
## Worked example idea
Checkout takes 900 ms at p95 against a 400 ms target. Break the path into DNS, TLS, LB, app, database and a payment call, add the numbers, find the biggest slice, and decide whether to cache, parallelize or cut a hop.
## Practice
Diagnose a request path from given timings and produce a latency budget with timeouts for each hop. Size a connection pool for 500 req/s at 80 ms average database time.
## Evidence
Submit the budget and diagnosis, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- a measured diagnosis (numbers per hop) before any fix;
- a budget that sums to the target, with percentiles named and timeouts nested inside the caller's deadline;
- a pool size derived from load, latency and downstream limits;
- one failure mode such as pool exhaustion or retry amplification with its mitigation.
Critical misconceptions that fail the gate:
- calling downstream services with no timeout;
- optimizing without measuring, or using averages to judge user-facing latency.
## Tutor notes
- Tutor only. If tail latency is unclear, show that ten sequential calls at p99 1 s mean about one in ten requests is slow.
- If Little's law is new, use a queue at a shop counter before the formula.
- Accept rounded arithmetic if assumptions are stated.
- Retest with a different path, for example a search request with three downstream calls.
