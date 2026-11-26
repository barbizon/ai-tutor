# Week 24: Final capstone
## Outcomes
- Integrate requirements, architecture, data, security, reliability, cost and implementation into one design.
- Prepare the full architecture packet.
- Defend the design under changing constraints.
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
Draft the capstone packet for a multi-tenant SaaS platform with AI capabilities and review it against the design review checklist. Practice the 5-minute opening and the three hardest questions you expect.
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
