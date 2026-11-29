# Week 24: Final capstone
## Outcomes
- Integrate requirements, architecture, data, security, reliability, cost and implementation into one design.
- Prepare the full architecture packet.
- Defend the design under changing constraints.
## Key terms (teach before asking)
- **Architecture packet**: the full set of design documents for one system, listed in the capstone specification (see exam.md of this module). Example: a house plan: floor plans, wiring, plumbing.
- **Traceability**: every design choice links back to a requirement that justifies it. Example: "read replicas exist because of the 300 ms search SLO".
- **Consistency across documents**: diagrams, data model, APIs, SLOs and threat model describe the same system with no contradictions. Example: the diagram shows a queue the API document never mentions.
- **Riskiest-assumption-first release**: a first release built to prove or break the most dangerous assumption early. Example: test the AI answer quality before building the admin console.
- **Opening statement**: a 5-minute start that gives the problem, the key decisions and where the risk lies. Example: "We chose X because Y; the biggest risk is Z."
- **Re-deriving under changed constraints**: when load, budget, rules or outages change, recompute the affected parts and say what changes. Example: "At 10x load the database is first to fail, so we add..."
- **Critical risk**: a risk that could cause data loss, a security breach or an outage the design cannot absorb; none may remain open. Example: an unauthenticated admin endpoint.

## Learn
- Integration: requirements drive quality targets, targets drive architecture, architecture drives cost and risk; every choice traces back to a requirement.
- Packet structure: see the capstone specification in modules/06-advanced-capstone/exam.md.
- Consistency across documents: diagrams, data model, APIs, SLOs and the threat model must agree.
- Phasing: a first release that proves the riskiest assumptions, then a roadmap with dependencies.
- Cost and capacity: a rough model with assumptions, unit cost and the scaling plan.
- Presenting: 60 minutes, lead with the problem and key decisions, spend time on the risky parts, keep backup slides for deep questions.
- Defending: concede real gaps, explain what would change your decision, separate an incorrect design from a missing guarantee, an unstated assumption and an optional detail.
- Changing constraints: be ready to re-derive, for example a 10x load, a budget cut, a new compliance rule, a regional outage.
- Resolving critical risks: no critical risk may be left open at the end.
## Worked example idea
Walk a short, scaled-down packet outline for a B2B document-signing product: key requirements, three containers, one flow with failure paths, tenant isolation approach, three ADRs, top risks. Use it only to show structure and depth.
## Practice
- **Deliverable**: a draft capstone packet and a rehearsed opening.
- **Format and size**: the packet as a short version of each item in the capstone specification (1-3 bullets or a small diagram each); a check against templates/design-review-checklist.md as a list of gaps; the 5-minute opening as 6-8 bullet lines; the three hardest questions you expect, each with a 2-line answer.
- **Format example (different topic)**: "Opening: 1. Problem and users. 2. Three key decisions. 3. The riskiest assumption and how release 1 tests it".
- **Judged on**: documents agree; decisions trace to requirements; critical risks are named with a plan.

## Evidence
Submit the draft packet, defend at least two tradeoffs, and explain one failure mode. The full defense is exam-m6.
## Rubric guidance
A strong answer shows:
- a packet whose parts agree with each other and trace to requirements;
- explicit quality targets with capacity, cost and SLOs;
- security, tenant isolation, AI risks and failure paths covered;
- ADRs that compare real alternatives and a phased roadmap;
- confident handling of changed constraints.
Critical misconceptions that fail the gate:
- any unresolved critical security, correctness or data-loss risk in the packet;
- a design with no tenant isolation enforcement at the data layer;
- AI components with no evaluation, permission or failure handling.
## Tutor notes
- Tutor only. Check the packet for contradictions first; those are the cheapest findings.
- Introduce constraints one at a time during the defense, not all at once.
- Use cumulative review: pull one question from each earlier module.
- Retest with a different product, for example a healthcare scheduling platform.
