# Week 16: Business and communication
## Outcomes
- Build a cost model and tie technical choices to business outcomes.
- Present a plan to technical and non-technical leaders and defend it.
- Align team structure with the architecture.
## Key terms (teach before asking)
- **Unit economics**: cost (or revenue) per unit of business value, for example per order or per tenant. Example: library: hosting costs $0.002 per loan.
- **Opportunity cost**: what you give up by spending time or money on this option instead of the next best. Example: library: three developers on a rewrite means no new features for a quarter.
- **Conway's law**: a system ends up mirroring the communication structure of the teams that build it. Example: library: three teams produce three separate apps.
- **Stream-aligned vs platform team**: a stream-aligned team owns a product flow end to end; a platform team provides shared tools that make those teams faster. Example: library: a Lending team ships features; a Platform team runs deployment.
- **Cognitive load**: how much a team can hold in its heads; ownership should fit it. Example: library: one team owning 12 services cannot know them all.
- **Technical strategy**: a diagnosis of the problem, guiding policies and coherent actions, including what you will not do. Example: library: slow deploys -> policy "one pipeline for all" -> action "migrate apps"; not doing: rewriting the catalog.
- **Roadmap phase and checkpoint**: a time slice that delivers value on its own, ending in a go/no-go check. Example: library: month 2 checkpoint - deploy time under 1 day, else stop and review.

## Learn
- Cost models: compute, storage, data transfer, licenses, people; unit economics (cost per order or per tenant); where the cost grows non-linearly.
- Build, buy and run costs over a time horizon, including migration and opportunity cost.
- Team topology: stream-aligned teams, platform teams, enabling teams; Conway's law (the system mirrors communication structure); cognitive load as a limit.
- Technical strategy: a diagnosis, guiding policies and coherent actions; saying what you will not do.
- Stakeholder persuasion: start from their goals (revenue, risk, time to market), quantify, offer options with a recommendation.
- Tradeoff presentation: lead with the decision, then options, numbers, risks and the ask.
- Handling pushback: separate facts from preferences; concede points that are right; propose a time-boxed experiment for disagreements about the future.
- Roadmapping modernization: phases, dependencies, value delivered at each phase, checkpoints.
## Worked example idea
A six-month plan to reduce deploy time from days to hours: cost of the status quo, three options, recommendation, phases, staffing, risks and what the leadership team must decide this month.
## Practice
- **Deliverable**: a six-month modernization plan with talking points, ready to present.
- **Format and size**: 1-2 pages: problem with cost of the status quo (numbers), 3 options with costs, a recommendation, 3 phases with checkpoints, team impact (2-3 lines), 3 risks, plus two hostile questions (challenges such as "why not do nothing?") with 2-line answers each.
- **Format example (different topic)**: "Recommendation: automate deploys first (cost 2 dev-months, saves 6 hours per release). Hostile question: why not buy a tool? Answer: it does not cover our approvals, and exit costs are high".
- **Judged on**: numbers support the recommendation; options are compared fairly; answers separate facts from preferences.

## Evidence
Submit the plan and talking points, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- cost estimates with assumptions, linked to a business outcome;
- an audience-appropriate framing with a clear recommendation and ask;
- team and ownership implications addressed;
- honest risks and a way to stage the work so value arrives early;
- composed handling of pushback.
Critical misconceptions that fail the gate:
- presenting a plan with no cost or business justification;
- hiding a known critical risk from the decision makers.
## Tutor notes
- Tutor only. Play the skeptical product leader: "what do I get in month two?"
- If the learner speaks only in technology terms, ask them to restate the point in revenue, risk or time.
- Retest with a different initiative, for example a data platform consolidation or an observability rollout.
