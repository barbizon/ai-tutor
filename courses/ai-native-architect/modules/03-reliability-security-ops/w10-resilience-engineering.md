# Week 10: Resilience engineering
## Outcomes
- Prevent a single dependency failure from cascading through a system.
- Set retry, timeout and breaker policies that help instead of amplify.
- Define recovery objectives and match the design to them.
## Key terms (teach before asking)
- **Cascading failure**: one slow or failing dependency makes its callers slow, which makes their callers fail, spreading through the system. Example: chat app: slow avatar service fills every web thread, so even sending messages stops.
- **Retry budget**: a cap on how much extra load retries may add (for example 10% of traffic) so layers of retries do not multiply. Example: chat app: three layers each retrying 3 times means 27 calls for one failure.
- **Circuit breaker**: a switch around a dependency: closed (normal), open (fail fast after many failures), half-open (probe whether it recovered). Example: chat app: after 50% errors, stop calling the avatar service for 30 s.
- **Bulkhead**: separate resources (thread pools, queues) per dependency or tenant so one cannot use up everything. Example: chat app: avatar calls get 10 threads; messages get their own 50.
- **Graceful degradation (fallback)**: a planned reduced mode when something fails: serve stale data, hide a feature, queue the work. Example: chat app: show initials instead of avatars.
- **RTO (recovery time objective)**: how long the service may be down before it must be back. Example: chat app: RTO 15 minutes.
- **RPO (recovery point objective)**: how much recent data you can afford to lose, measured in time. Example: chat app: RPO 1 minute means a backup or replica at most 1 minute behind.
- **Restore drill**: actually restoring from backup on a schedule to prove it works and measure the real RTO. Example: chat app: quarterly restore into a test environment, timed.

## Learn
- Failure types: crash, slowness, partial failure, overload; slowness is usually worse than a crash.
- Timeouts everywhere, with deadlines propagated.
- Retries: only for idempotent or key-protected operations, bounded, exponential backoff with jitter, a retry budget to prevent amplification across layers.
- Circuit breakers: closed, open, half-open; fail fast and probe for recovery.
- Bulkheads: separate pools or queues per dependency or tenant so one cannot starve the rest.
- Graceful degradation: serve stale data, hide a feature, queue the work; decide the degraded mode in advance.
- Load shedding and rate limits protect the core path.
- Recovery objectives: RTO (how long until service returns), RPO (how much data loss is acceptable); backups, replicas, restore drills.
- Chaos and game days: practice failure before it happens.
## Worked example idea
A recommendations call inside checkout starts taking 20 s. Without timeout and breaker, threads fill, checkout stalls, and the whole site goes down. Redesign with a timeout, breaker, fallback and a bulkhead.
## Practice
- **Deliverable**: a redesign of a cascading-failure scenario, with RTO and RPO per component.
- **Format and size**: (a) 4-6 lines naming the failure chain and the fixes (timeout, retry rule, breaker, bulkhead, fallback) in order of the request path; (b) a table: component | RTO | RPO | mechanism that meets it (backup, replica, restore drill...).
- **Format example (different topic)**: "Component: message database | RTO 15 min | RPO 1 min | replica promoted automatically + continuous log shipping".
- **Judged on**: each fix prevents spread rather than hiding the failure; RTO and RPO are numeric and each has a mechanism.

## Evidence
Submit the redesign, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- the failure chain traced step by step;
- timeouts, bounded jittered retries, a breaker and a bulkhead used where they fit;
- a defined degraded mode for non-critical dependencies;
- RTO and RPO with a mechanism for each and a note on testing recovery.
Critical misconceptions that fail the gate:
- unbounded retries without jitter across several layers;
- treating backups as proven without a restore test;
- no degraded mode for a non-critical dependency on the critical path.
## Tutor notes
- Tutor only. If retry amplification is unclear, multiply: three layers, three attempts each, is 27 calls to the failing service.
- Do not demand a specific library; judge the policy.
- Retest with a different failure, for example a slow database replica or a failing identity provider.
