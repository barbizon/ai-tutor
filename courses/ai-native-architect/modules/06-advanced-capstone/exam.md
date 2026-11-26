# Exam 6 / Capstone: multi-tenant SaaS with AI

## Format
- A 60-minute design presentation and defense, plus a complete architecture packet.
- Concepts (20 points): cumulative questions across all modules.
- Design (45 points): the packet and the presented architecture.
- Risks (20 points): failure, security and AI risk analysis; the tutor adds load, budget and compliance constraints as the exercise progresses.
- Defense (15 points): answers under changed constraints.
- Pass only after critical risks are resolved.

## Capstone specification
Scenario: design a multi-tenant SaaS product with user authentication, tenant isolation, public APIs, asynchronous workflows, AI-powered support or search, audit logging, and measurable availability and latency goals. The tutor introduces realistic load, budget and compliance constraints as the exercise progresses.

## Architecture packet
- Requirements and assumptions document with explicit scope and quality targets.
- C4 context and container diagrams, request flows and failure-path diagrams.
- Data model, consistency invariants, API contracts and event schemas.
- Capacity estimate, rough cost model, scaling plan and SLOs.
- Threat model, tenant isolation, secrets and access control plan.
- Observability, incident response, rollout, rollback and disaster recovery plans.
- At least three ADRs, a risk register and a phased delivery roadmap.
- Scope: the packet items and questions draw only on w01-w24; w21-w24 terms are fair game. Define any other term before asking about it.

## Pass rule
At least the current pass mark overall, with no critical security, correctness or data-loss misconception and no unresolved critical risk. If not passed, remediate and retest with a different scenario.
Publish the rubric first; withhold solutions until after submission.
