# Week 22: Complex workflows
## Outcomes
- Choose between orchestration and choreography for a workflow.
- Design a multi-step workflow with retries, compensation and recovery.
- Handle integrations with unreliable external systems.
## Key terms (teach before asking)
- **Choreography**: services react to each other's events with no central controller; low coupling but the whole flow is hard to see. Example: pizza kitchen: the oven team starts when the dough team announces ready.
- **Orchestration (workflow engine)**: one coordinator holds the flow's state and tells each service what to do next; easier to follow and monitor, but it is a central component. Example: pizza kitchen: a head chef calls each step.
- **Durable workflow state**: step results, retry counters and deadlines stored persistently so the flow resumes after a crash. Example: parcel flow: the DB row says step 3 of 5 is done.
- **Step contract**: for each step: input, output, timeout, retry rule, whether it is idempotent, and its compensation. Example: "Charge card | input order ID | timeout 10 s | retry 3 with the same key | compensation: refund".
- **Manual repair queue (human task)**: a place where stuck or failed items go for a person, with deadlines and escalation. Example: support list of orders stuck for over 1 hour.
- **Webhook signature and replay safety**: the receiver verifies a signature proving the sender, and ignores events it has already processed. Example: parcel tracking: reject calls with a bad signature; ignore event ID 55 on second delivery.
- **Reserve first, charge last**: put the steps that can be undone first and the one that cannot (charging, shipping) at the end. Example: hold the room, then charge.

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
- **Deliverable**: a multi-step workflow design.
- **Format and size**: 1-2 pages: a states table with each state's next safe action; a step table (see step contract) for 4-6 steps; 4-6 lines on crash recovery and on what happens when a compensation fails; monitoring (2-3 alerts); one line: orchestrated or choreographed and why.
- **Format example (different topic)**: "Step: reserve hotel | timeout 5 s | retry 3, key = booking ID | compensation: cancel (idempotent) | on failure: manual repair queue".
- **Judged on**: every step has a contract; recovery knows the next safe action; compensation failure is handled.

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
