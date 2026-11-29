# Week 13: Domain modeling
## Outcomes
- Discover a domain with stakeholders and build a shared language.
- Identify bounded contexts and aggregates and their invariants.
- Connect domain boundaries to module and service boundaries.
## Key terms (teach before asking)
- **Stakeholder**: anyone who uses, pays for, runs or is affected by the system, and knows part of the domain. Example: library: members, librarians, the accountant who handles fines.
- **Domain and subdomain (core vs generic)**: the domain is the business area; subdomains are its parts. Core is what sets the business apart; generic is the same everywhere (buy it). Example: library: a lending-recommendation service is core; payroll is generic.
- **Ubiquitous language**: one shared vocabulary used by business and code, where each word has one meaning inside a context. Example: library: "loan" always means a copy currently with a member, never a reservation.
- **Bounded context**: an area where the model and its words are consistent; the same word may mean something else in another context. It owns its data. Example: library: "member" in Lending (has loans) vs in Billing (has a payment method).
- **Context map**: a diagram of how contexts relate: upstream feeds downstream, and an anti-corruption layer translates the other side's model so it does not leak in. Example: library: Lending (upstream) -> Billing (downstream), Billing translating loan events into charges.
- **Aggregate**: a cluster of objects changed together in one transaction through one root; other aggregates are referenced by ID. Example: library: a Loan with its renewals is one aggregate; the Member is referenced by ID.
- **Entity vs value object**: an entity has an identity and changes over time; a value object is defined by its values and is replaceable. Example: library: a Member is an entity; a DateRange "3-17 May" is a value object.
- **Event storming**: a workshop that lays out business events (past tense) on a timeline to find steps, owners and where words change meaning. Example: library: BookBorrowed -> BookDue -> FineCharged -> FinePaid.

## Learn
- Domain-driven design at architecture level: problem space vs solution space; core, supporting and generic subdomains.
- Stakeholder discovery: interviews, event storming, asking for examples and exceptions rather than features.
- Ubiquitous language: the same word means the same thing in a context; the same word may mean different things across contexts (for example "customer" in Sales vs Billing).
- Bounded contexts: where a model and its language are consistent; each context owns its data.
- Context mapping: upstream and downstream, shared kernel, customer-supplier, anti-corruption layer.
- Aggregates: a consistency boundary with a root; one transaction changes one aggregate; reference others by ID.
- Entities vs value objects; domain events as facts between aggregates and contexts.
- Boundaries and teams: a context is a natural unit of ownership; do not split a context across teams without need.
- Warning signs: a "god" model, shared tables across contexts, language disputes between teams.

## Worked example idea
A food-delivery business. Event-storm the flow (order placed, restaurant accepted, courier assigned, delivered, paid), find where words change meaning, and draw four contexts with the events between them.
## Practice
- **Deliverable**: a domain model of a business of your choice.
- **Format and size**: 1-2 pages: (a) 4-6 stakeholders and 5 questions to ask; (b) 6-10 glossary terms; (c) 3-5 bounded contexts, each with the data it owns; (d) 2-3 aggregates, each with one invariant; (e) a context map as 3-6 arrows, each upstream -> downstream with the event or call that crosses.
- **Format example (different topic)**: "Context: Lending | owns loans, due dates | aggregate Loan | invariant: a copy is on at most one active loan".
- **Judged on**: contexts follow language changes; each context owns its data; aggregates have invariants.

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
