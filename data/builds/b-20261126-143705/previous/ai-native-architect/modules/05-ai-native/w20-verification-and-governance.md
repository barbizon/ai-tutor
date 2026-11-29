# Week 20: Verification and governance
## Outcomes
- Audit AI-generated code and designs for correctness, security and operability.
- Choose tests, evals and monitoring that fit AI-assisted systems.
- Set human oversight and a risk register.
## Key terms (teach before asking)
- **Property-based test**: a test that states a rule that must hold for many generated inputs, not one hand-picked case. Example: for any list, sorting twice equals sorting once.
- **Contract and integration tests**: an integration test runs real components together; a contract test checks that caller and callee agree on the interface. Example: the app test calls the real database; a contract test checks the field names.
- **Static analysis and scanning**: tools that read code, dependencies, secrets or images for known bad patterns; they miss design flaws. Example: a scanner flags an outdated library, but not a missing permission check.
- **Regression eval**: a fixed set of test cases rerun on every change to a prompt or model to detect quality drops. Example: 200 labeled emails scored before each release.
- **LLM-as-judge**: using a model to score another model's output, with humans spot-checking. Example: a model rates 100 answers as correct or not; people recheck 10.
- **Drift**: quality or inputs slowly changing in production versus what was tested. Example: new slang makes sentiment accuracy fall from 92% to 85%.
- **Kill switch**: a control that quickly turns a feature off or to a safe mode. Example: a flag that disables auto-replies.
- **Risk register**: a table of risks: likelihood, impact, mitigation, owner, status. Example: "Auto-replies leak data | medium | high | output filter | Sam | open".

## Learn
- Code review for AI output: invariants, concurrency, error paths, resource limits, security, unneeded dependencies, hidden behavior changes.
- Test types: unit, property-based (invariants over many inputs), integration, contract, end-to-end; where each catches different bugs.
- Security scanning: static analysis, dependency and secret scanning, container scanning; scanners find known patterns, not design flaws.
- Evals for model behavior: labeled datasets, regression suites, adversarial cases, LLM-as-judge with spot-checks by humans, metrics tracked per release.
- Monitoring in production: quality metrics, drift, cost, refusal and escalation rates, user feedback loops.
- Human oversight: which decisions need approval, review sampling, escalation paths, kill switches.
- Governance: policy for AI use, data handling, model and prompt versioning, audit trails, incident process for AI failures.
- Risk register: risk, likelihood, impact, mitigation, owner, status; update it as the system changes.
- Independent validation of assumptions: performance evidence, rollback readiness, observability before release.
## Worked example idea
An AI-generated payment retry service passes its unit tests. Audit it: find that retries reuse no idempotency key and that two instances can claim the same job; write the property test and the integration test that expose both, and list the risks.
## Practice
- **Deliverable**: an audit of a flawed AI-generated code sample and design, with a risk register.
- **Format and size**: a findings table of 5-8 rows: finding | severity | file/line or component | test or eval that would catch it; then a risk register of 4-6 rows: risk | likelihood | impact | mitigation | owner.
- **Format example (different topic)**: "Retry reuses no idempotency key | high | retry.go:42 | integration test calling twice".
- **Judged on**: findings are real and graded by severity; each names the test that catches it; the register has owners.

## Evidence
Submit the audit and register, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- findings with severity and the specific reason each is wrong;
- tests and evals mapped to findings, including property or integration tests for invariants;
- monitoring and human oversight defined with owners;
- a risk register with likelihood, impact, mitigation and owner;
- recognition that passing tests means only the tested behavior passed.
Critical misconceptions that fail the gate:
- treating passing unit tests as proof of production readiness;
- relying on a scanner or an LLM judge alone as the safety control.
## Tutor notes
- Tutor only. Plant two or three real flaws in the sample and one harmless oddity, so the learner must separate flaws from style.
- Do not penalize missing tool names; grade the checks.
- Retest with a different artifact, for example a generated caching layer or an auth middleware.
