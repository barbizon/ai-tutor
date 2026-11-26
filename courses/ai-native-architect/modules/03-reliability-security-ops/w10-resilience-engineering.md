# Week 10: Resilience engineering
## Outcomes
- Prevent a single dependency failure from cascading through a system.
- Set retry, timeout and breaker policies that help instead of amplify.
- Define recovery objectives and match the design to them.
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
Redesign a given cascading-failure scenario and define RTO and RPO for each component with the mechanism that meets each.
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
