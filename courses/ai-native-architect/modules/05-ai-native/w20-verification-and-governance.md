# Week 20: Verification and governance
## Outcomes
- Audit AI-generated code and designs for correctness, security and operability.
- Choose tests, evals and monitoring that fit AI-assisted systems.
- Set human oversight and a risk register.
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
Audit a flawed AI-generated code sample and system design: list findings by severity, name the tests and evals that would have caught each, and write a risk register.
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
