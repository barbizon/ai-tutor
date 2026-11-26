# Week 4: Architecture communication
## Outcomes
- Communicate a design with C4 views at the right level of detail.
- Identify the critical path and the bottlenecks of a design.
- Run and take part in a focused design review.
## Key terms (teach before asking)
- **C4 context view**: one box for your system, surrounded by its users and external systems; no internals. Example: library: members, librarians, the email provider and the payment gateway around one "Library system" box.
- **C4 container view**: the deployable pieces inside the system (web app, API, database, queue) and the protocol on each arrow. Example: library: browser -> HTTPS -> API -> SQL -> database; API -> queue -> email worker.
- **Mermaid (text diagram)**: diagrams written as text that renders as a picture; fine for this course, no drawing tool needed. Example: `graph LR; Member-->API; API-->DB` draws two arrows.
- **Critical path**: the chain of steps whose speed or failure decides what the user experiences. Example: library: search -> pick book -> borrow; if borrow fails the visit failed, if the newsletter fails nobody notices.
- **Single point of failure**: one component whose failure takes down the whole path, because there is no second copy. Example: library: one database server with no standby.
- **Bottleneck and headroom**: the bottleneck is the hop with the least spare capacity; headroom = capacity minus load, as a percentage of capacity. Example: library: API handles 200 req/s at 100 req/s load (50% headroom); the database handles 120 (17%), so the database is first to break.
- **Peak requests per second estimate**: users x actions per user per day / 86,400 s = average per second; multiply by a peak factor (often 3-10) for the peak. Example: library: 10,000 members x 5 actions/day = 0.6 req/s average; x10 peak = about 6 req/s.
- **Risk ranking**: each risk gets an impact and a likelihood estimate with a reason; rank by the product, then add one mitigation. Example: library: database dies (impact high, likelihood medium) outranks typo in a banner (impact low).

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
- **Deliverable**: a short design pack for an online-ordering system at 100,000 users.
- **Format and size**: (a) one context diagram and one container diagram in Mermaid or plain text, each under 12 boxes, with protocols on arrows; (b) a critical path as 4-6 numbered hops, each with peak req/s, capacity and headroom (state assumptions first); (c) the top five risks as a table: risk | impact | likelihood | mitigation.
- **Format example (different topic)**: "Hop 2: API -> database | peak 120 req/s | capacity 150 | headroom 20% | first limit" or "Risk | impact high | likelihood medium | add a standby database".
- **Judged on**: diagrams are readable alone; the bottleneck is found by numbers; risks are ranked with a reason.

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
