# Week 18: AI-assisted development
## Outcomes
- Break work into tasks an AI agent can do and a human can verify.
- Write agent instructions and set up a safe coding workflow.
- Define acceptance criteria that catch wrong but plausible code.
## Key terms (teach before asking)
- **Coding agent**: an AI that edits code, runs commands and tests in a repository on your behalf. Example: assistant asked to rename a function across a project.
- **Task with a done condition**: a small unit of work with a stated check that proves it is finished. Example: "Add a validate() to Form; done when 3 listed tests pass and no other file changes."
- **Agent instructions**: the written brief an agent follows: goals, constraints, coding standards, files in scope, test commands and what not to touch. Example: "Only edit /src/form; run npm test; do not change dependencies."
- **Sandbox**: a restricted, throwaway environment with no production credentials or data. Example: a container with a copy of the code and fake data.
- **Approval gate**: a point where a human must review before work continues: merge, new dependency, migration, side effect. Example: a person reads the diff before merge.
- **Acceptance criteria**: testable statements of what makes the result correct, including cases that catch wrong-but-plausible code. Example: "Empty input returns an error, not an empty success."
- **Diff review**: reading the exact changes line by line for logic, edge cases, security and unrelated edits, not just running the tests. Example: the diff also edits a config file nobody asked about.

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
- **Deliverable**: a written AI coding workflow for a team.
- **Format and size**: 1-1.5 pages: a task template (5-7 fields); agent instructions (8-12 lines); sandbox rules (3-4 lines); a table of approval gates (gate | who approves); 4-6 acceptance criteria for one example task, at least two catching wrong-but-plausible code; a diff-review checklist of 6-8 items.
- **Format example (different topic)**: "Task template field: Done condition - 'tests X, Y pass and no files outside /src/form change'".
- **Judged on**: tasks are small and verifiable; gates sit before irreversible steps; the checklist targets typical AI mistakes.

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
