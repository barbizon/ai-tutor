# Week 22: Complex workflows
## Outcomes
- Choose between orchestration and choreography for a workflow.
- Design a multi-step workflow with retries, compensation and recovery.
- Handle integrations with unreliable external systems.
## Learn
- Event-driven systems: events as facts, event schemas and versioning, consumers evolve independently, tracing causality across services.
- Choreography: services react to each other's events; low coupling, hard to see the whole flow.
- Orchestration: a central workflow engine or coordinator holds the state and issues commands; easier to reason about and observe, central component to operate.
- Choosing: few steps and clear ownership suggest choreography; many steps, branching, timeouts and compensation suggest orchestration.
- Sagas: ordered local transactions with compensations; compensation must be idempotent and can itself fail; some actions cannot be undone and need a different strategy (reserve first, charge last).
- Durable workflow state: persisted step outputs, retry counters, deadlines; resumption after a crash.
- Step execution rules: stable operation ID per step, atomic claim, lease with ownership token, provider idempotency; unknown outcome handling.
- Timeouts and human tasks: deadlines, escalation, manual repair queue.
- Integrations: contract tests, anti-corruption layer, rate limits, webhooks with signature verification and replay safety.
- Observability for workflows: status per instance, stuck-workflow alerts, a timeline view.
## Worked example idea
Travel booking: reserve flight, reserve hotel, charge, issue tickets. Show the saga with compensations (cancel reservation, refund), a step whose cancel fails, and where a stuck workflow surfaces for a human.
## Practice
Design a multi-step workflow with retries and compensation: states, step contracts, recovery after a crash, compensation failure handling and monitoring. Say whether it is orchestrated or choreographed and why.
## Evidence
Submit the workflow design, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- an orchestration or choreography choice with reasons;
- persisted workflow state, stable step identities, atomic claim and lease handling;
- compensation that is idempotent, with a path for compensation failure;
- unknown outcomes handled by lookup, verified-key replay or escalation;
- monitoring for stuck instances.
Critical misconceptions that fail the gate:
- assuming compensation always succeeds;
- retrying a side-effecting step with no stable identity or provider guarantee;
- no way to find or repair a workflow that is stuck.
## Tutor notes
- Tutor only. This week builds on Week 2 and Week 8; check those first with a short retrieval question.
- If the learner puts all logic in events, ask how an operator would see where one order is stuck.
- Retest with a different workflow, for example employee onboarding or marketplace payouts.
