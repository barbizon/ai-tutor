# Week 18: AI-assisted development
## Outcomes
- Break work into tasks an AI agent can do and a human can verify.
- Write agent instructions and set up a safe coding workflow.
- Define acceptance criteria that catch wrong but plausible code.
## Learn
- Task decomposition: small, independently verifiable steps with a clear done condition.
- Agent instructions: goals, constraints, coding standards, files in scope, commands to run tests, things not to touch.
- Repository context: what to give the agent (architecture notes, interfaces, examples) and what to withhold (secrets, production data).
- Sandboxing: restricted file and network access, throwaway environments, no production credentials.
- Approval gates: human review before merge, before dependency changes, before migrations and before anything with side effects.
- Verification loop: tests written or reviewed first, run by the system rather than claimed by the agent, then diff review.
- Failure patterns of AI code: plausible but wrong logic, invented APIs, missing edge cases, weak error handling, silent security flaws, over-broad changes.
- Reviewing AI output: read the diff for invariants, concurrency, error paths and security, not only for style.
- Teach enough implementation fundamentals to recognize mistakes; do not delegate what you cannot review.
- Traceability: record the prompt, the plan and the review decisions for important changes.
## Worked example idea
Adding an idempotent refund endpoint with an agent: write the invariants and tests first, let the agent implement, then review the diff for the claim-and-lease logic and for missing duplicate-call tests.
## Practice
Design an AI coding workflow for a team: task template, agent instructions, sandbox, approval gates, acceptance criteria and a checklist for reviewing the diff.
## Evidence
Submit the workflow, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- tasks small enough to verify, with executable acceptance criteria;
- a sandbox and approval gates matched to risk;
- independent verification, not the agent's own claim that tests pass;
- a review checklist aimed at AI-specific failure patterns.
Critical misconceptions that fail the gate:
- merging AI-generated code because tests pass without reviewing invariants and security;
- giving the agent production credentials or unreviewed write access.
## Tutor notes
- Tutor only. Show a short, subtly wrong snippet and ask what the tests would need to catch it.
- If the learner relies on the agent to write both code and tests, point out the shared blind spot.
- Retest with a different feature, for example a rate limiter or a migration script.
