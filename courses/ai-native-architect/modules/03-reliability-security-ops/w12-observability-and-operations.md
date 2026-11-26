# Week 12: Observability and operations
## Outcomes
- Instrument a system with logs, metrics and traces that answer real questions.
- Define SLIs, SLOs and error budgets and use them for decisions.
- Run a safe rollout and an incident, and write a blameless postmortem.
## Key terms (teach before asking)
- **Logs, metrics, traces**: a log is a record of one event with context; a metric is a number aggregated over time; a trace follows one request across services. A correlation ID ties them together. Example: library: log "loan 7 failed"; metric "loans/min"; trace of one borrow through three services, all tagged req-123.
- **Golden signals**: the four things to watch on any service: latency, traffic, errors, saturation (how full it is). Example: library API: p95 latency, req/s, 5xx rate, database connections used.
- **SLI, SLO, error budget**: SLI is the measurement (share of fast, successful requests); SLO the target for it; the error budget is the allowed shortfall, such as 0.1% failures per month. Example: library: SLO 99.9% of borrows succeed; budget 43 failed minutes a month.
- **Burn rate alert**: an alert on how fast the error budget is being used, so slow leaks and fast fires both page, symptoms before causes. Example: library: page if a month of budget would be gone in 2 days.
- **Runbook**: a short step-by-step guide linked from an alert: what it means, how to check, how to mitigate. Example: library: "Loan errors high: 1. check database connections, 2. restart the loan pods, 3. escalate".
- **Canary, blue-green, feature flag**: canary: new version for a few users first; blue-green: two full environments, switch traffic; feature flag: turn a feature on or off without a deploy. Example: library: new search on for 5% of members, rolled back by switching a flag.
- **Mitigate first, diagnose later**: in an incident, restore service quickly (rollback, failover) before hunting the root cause. Example: library: roll back last deploy first, read the logs afterwards.
- **Blameless postmortem**: a written review with timeline, impact, causes and owned action items, focused on system gaps, not on who erred. Example: library: "the alert fired after 20 min because its threshold was too high" - fix the threshold.

## Learn
- Logs (events with context), metrics (aggregated numbers), traces (a request across services); correlation IDs.
- Golden signals: latency, traffic, errors, saturation; RED and USE as checklists.
- SLI (a measured ratio), SLO (the target), error budget (allowed unreliability); alert on burn rate and symptoms, not on every cause.
- Alert design: actionable, owned, linked to a runbook; avoid alert fatigue.
- Rollout: canary, blue-green, feature flags, automatic rollback on SLO breach; database changes must work with both the old and the new code while a rollout is in progress.
- Rollback readiness: every change has a tested way back.
- Incident response: roles (incident commander, communications, operations), mitigate first and diagnose later, timeline.
- Postmortem: blameless, facts and timeline, contributing causes, action items with owners and dates.
- Operational readiness: on-call, runbooks, dashboards, capacity alerts, backup and restore tested.
## Worked example idea
Checkout error rate rises at peak. Walk from alert to dashboard to trace to the failing dependency, mitigate by rollback, then write the timeline and three action items.
## Practice
- **Deliverable**: a postmortem for a peak-traffic outage, built from signals you are given.
- **Format and size**: a one-page postmortem: summary (2 lines), impact (numbers), timeline (6-10 timestamped lines), root and contributing causes (3-5 bullets), 3-5 action items each with owner and date.
- **Format example (different topic)**: "10:02 - error rate alert fires; 10:09 - deploy rolled back; 10:11 - errors back to normal".
- **Judged on**: timeline matches the signals; causes are system-level; actions are specific, owned and dated.

## Evidence
Submit the postmortem, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- an investigation that follows evidence from symptom to cause;
- SLIs and SLOs with numbers and an error-budget policy;
- mitigation before root cause, a tested rollback path;
- a blameless postmortem with causes, not culprits, and owned actions;
- alerts that are actionable.
Critical misconceptions that fail the gate:
- shipping without a rollback path for a risky change;
- an SLO without a measurable SLI;
- a postmortem that ends at human error with no system fix.
## Tutor notes
- Tutor only. If the learner jumps to a root cause, ask what evidence separates it from the next-best explanation.
- Provide the outage signals gradually, one at a time, like a real investigation.
- Retest with a different outage, for example a slow-burn memory leak or a bad deploy at off-peak.
