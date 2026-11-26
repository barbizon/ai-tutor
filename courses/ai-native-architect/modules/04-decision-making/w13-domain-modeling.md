# Week 13: Domain modeling
## Outcomes
- Discover a domain with stakeholders and build a shared language.
- Identify bounded contexts and aggregates and their invariants.
- Connect domain boundaries to module and service boundaries.
## Learn
- Domain-driven design at architecture level: problem space vs solution space; core, supporting and generic subdomains.
- Ubiquitous language: the same word means the same thing in a context; the same word may mean different things across contexts (for example "customer" in Sales vs Billing).
- Bounded contexts: where a model and its language are consistent; each context owns its data.
- Context mapping: upstream and downstream, shared kernel, customer-supplier, anti-corruption layer.
- Aggregates: a consistency boundary with a root; one transaction changes one aggregate; reference others by ID.
- Entities vs value objects; domain events as facts between aggregates and contexts.
- Stakeholder discovery: interviews, event storming, asking for examples and exceptions rather than features.
- Boundaries and teams: a context is a natural unit of ownership; do not split a context across teams without need.
- Warning signs: a "god" model, shared tables across contexts, language disputes between teams.
## Worked example idea
A food-delivery business. Event-storm the flow (order placed, restaurant accepted, courier assigned, delivered, paid), find where words change meaning, and draw four contexts with the events between them.
## Practice
Model a business domain of your choice: list stakeholders and questions, the ubiquitous language, bounded contexts with their owned data, key aggregates with invariants, and a context map.
## Evidence
Submit the domain model, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- contexts drawn from language and ownership differences, not from technical layers;
- aggregates sized by the invariants they protect, linked by ID;
- a context map with the relationship type and an integration approach;
- the link from contexts to module or service boundaries, and a split-or-merge reason.
Critical misconceptions that fail the gate:
- one shared database model across contexts presented as a clean boundary;
- aggregates so large that one transaction spans most of the system.
## Tutor notes
- Tutor only. If the learner lists nouns, ask where the same noun behaves differently.
- Keep DDD vocabulary light; check the thinking, not the terms.
- Retest with a different domain, for example insurance claims or an online course platform.
