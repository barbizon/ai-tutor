# Week 5: Networking and performance
## Outcomes
- Trace a request through DNS, TCP, TLS, load balancer and application, and say where time goes.
- Build a latency budget and set timeouts that fit it.
- Size connection pools and explain what happens when they are exhausted.
## Key terms (teach before asking)
- **Hop**: one step a request passes through (browser, DNS, load balancer, app, database, external API). Example: library: browser -> load balancer -> API -> database is three hops after the browser.
- **Percentiles (p50, p95, p99) and tail latency**: pN is the time N% of requests beat; the slow tail matters because users hit it often, and it compounds across sequential calls. Example: chat app: p50 40 ms, p99 1 s; ten sequential calls make about one in ten users wait over a second.
- **Latency budget**: the end-to-end time target split across hops so the parts sum to the target. Example: chat app: 300 ms total = 20 DNS/TLS + 20 load balancer + 100 app + 100 database + 60 slack.
- **Timeout and deadline**: a timeout is how long one call waits before giving up; a deadline is the whole request's time limit, passed down so inner timeouts are shorter than it. Example: chat app: user request deadline 2 s; call to the avatar service times out at 300 ms.
- **Connection pool**: a fixed set of reusable connections to a downstream such as a database; when all are busy, new requests wait in line. Example: library: pool of 20 database connections; request 21 queues until one is free.
- **Little's law**: concurrent requests in the system = arrival rate x time each takes. Example: coffee shop: 2 customers/min x 3 min each = 6 people inside at once.
- **Load balancer (L4 vs L7)**: spreads requests over servers; L4 routes by network connection, L7 by HTTP content such as path or header. Example: library: /search goes to search servers, /loans to loan servers (L7).

## Learn
- DNS: resolution, TTL, caching, and why DNS changes are slow to take effect.
- HTTP: versions (1.1 keep-alive, 2 multiplexing), headers, caching headers, status classes.
- TCP: handshake, slow start, retransmits; TLS: handshake cost, session resumption, termination point.
- Load balancing: L4 vs L7, algorithms (round robin, least connections), health checks, connection draining.
- Latency budget: end-to-end target split across hops; p50 vs p95 vs p99; tail latency compounds across sequential calls.
- Timeouts: every outbound call has one, shorter than the caller's own deadline; propagate deadlines.
- Little's law as a sizing tool: concurrent requests = arrival rate x latency.
- Connection pools: pool size vs database and downstream limits; a full pool turns slowness into queueing and then failure.
- Diagnosis method: measure first (a timing per hop; a trace is a record of the time each hop took), then change one thing.

## Worked example idea
Checkout takes 900 ms at p95 against a 400 ms target. Break the path into DNS, TLS, LB, app, database and a payment call, add the numbers, find the biggest slice, and decide whether to cache, parallelize or cut a hop.
## Practice
- **Deliverable**: a latency diagnosis with a budget and timeouts, plus a connection pool size.
- **Format and size**: (a) a table of hops: measured time | share of total | budget | timeout, with a one-line diagnosis naming the biggest slice and the single change you would try first; (b) pool size: the arithmetic (arrival rate x time, plus headroom) in 3-5 lines, and what happens when the pool is exhausted. State percentiles and assumptions.
- **Format example (different topic)**: "Hop: database | measured p95 120 ms | 40% of total | budget 80 ms | timeout 150 ms" or "Pool: 30 req/s x 0.05 s = 1.5 concurrent -> pool of 4 with headroom".
- **Judged on**: diagnosis is based on measured numbers; timeouts nest inside the caller's deadline; pool size is derived, not guessed.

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
