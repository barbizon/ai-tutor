# Week 4: Architecture communication
## Outcomes
- Communicate a design with C4 views at the right level of detail.
- Identify the critical path and the bottlenecks of a design.
- Run and take part in a focused design review.
## Learn
- C4 context view: the system, its users and external systems; no internals.
- C4 container view: deployable units, data stores and the protocols between them.
- C4 component view: the parts inside one container, drawn only where it clarifies a risk.
- Text diagrams (Mermaid) are acceptable; each diagram has one purpose and a legend of arrows and protocols.
- Critical path: the chain of steps whose latency or failure decides the user outcome; mark sync hops and their timeouts.
- Bottleneck mapping: for each hop estimate load, capacity and headroom; the lowest headroom is the first limit.
- Failure-path diagrams: what the user sees when each dependency fails.
- Design review: read the requirements first, check the design against them, record findings with severity and owner.
- Stating assumptions and open questions on the page, so reviewers attack the right things.
## Worked example idea
An online ordering platform at 100,000 users. Draw a context and a container diagram, mark the critical path (browse, cart, checkout, payment), estimate peak requests for each hop, and list the five biggest risks with a mitigation each.
## Practice
Present an online-ordering design for 100,000 users using C4 context and container views, a critical-path walkthrough and a ranked list of the top five risks.
## Evidence
Submit the diagrams and risk list, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- diagrams at the right level, readable on their own, with protocols and data stores labeled;
- a critical path with timeouts and a bottleneck found by numbers, not by guess;
- risks ranked by impact and likelihood, each with a concrete mitigation;
- assumptions written down and a clear verbal walkthrough.
Critical misconceptions that fail the gate:
- presenting a design with a single point of failure on the critical path and not noticing it;
- ranking risks without any estimate behind the ranking.
## Tutor notes
- Tutor only. If diagrams are cluttered, have the learner redraw one view with a single message. Text or Mermaid is enough.
- If bottlenecks are guessed, ask for requests per second at each hop and the capacity of the weakest one.
- Do not penalize style of notation; grade the information shown.
- Retest with a different system, for example a ride-sharing dispatch or a ticketing site.
