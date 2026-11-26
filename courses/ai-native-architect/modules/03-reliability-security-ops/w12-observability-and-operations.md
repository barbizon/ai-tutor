# Week 12: Observability and operations
## Outcomes
- Instrument a system with logs, metrics and traces that answer real questions.
- Define SLIs, SLOs and error budgets and use them for decisions.
- Run a safe rollout and an incident, and write a blameless postmortem.
## Learn
- Logs (events with context), metrics (aggregated numbers), traces (a request across services); correlation IDs.
- Golden signals: latency, traffic, errors, saturation; RED and USE as checklists.
- SLI (a measured ratio), SLO (the target), error budget (allowed unreliability); alert on burn rate and symptoms, not on every cause.
- Alert design: actionable, owned, linked to a runbook; avoid alert fatigue.
- Rollout: canary, blue-green, feature flags, automatic rollback on SLO breach; database migration compatibility (see Week 15).
- Rollback readiness: every change has a tested way back.
- Incident response: roles (incident commander, communications, operations), mitigate first and diagnose later, timeline.
- Postmortem: blameless, facts and timeline, contributing causes, action items with owners and dates.
- Operational readiness: on-call, runbooks, dashboards, capacity alerts, backup and restore tested.
## Worked example idea
Checkout error rate rises at peak. Walk from alert to dashboard to trace to the failing dependency, mitigate by rollback, then write the timeline and three action items.
## Practice
Investigate a given peak-traffic outage from provided signals and write a concise postmortem with timeline, cause, impact and actions.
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
