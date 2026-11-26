# Week 17: LLM and agent fundamentals
## Outcomes
- Explain what an LLM can and cannot be relied on to do, in architectural terms.
- Specify an AI feature with boundaries and measurable success criteria.
- Design tool use and structured output so failures are contained.
## Learn
- How LLM systems behave: they predict plausible text; output is non-deterministic and can be confidently wrong; no built-in guarantee of truth.
- Context windows: limited input, cost and latency grow with size, relevant information can be lost in long contexts.
- Context engineering: what goes in, in what order, what is retrieved, what is summarized, what is left out.
- Structured outputs: schemas, validation, and a repair or reject path when output does not parse.
- Tool use: the model proposes a call, the system executes it; permissions, argument validation, timeouts, idempotency for side effects.
- Agents: loops of plan, act, observe; step limits, budgets, stop conditions, human approval for risky actions.
- Model limitations: hallucination, stale knowledge, sensitivity to prompt wording, inconsistency across versions.
- Cost and latency: tokens in and out, model size tradeoffs, caching, batching.
- Vendor-specific details change fast; verify current documentation and keep fundamentals separate from vendor facts.
- Success criteria: measurable on a labeled sample (accuracy, refusal rate, latency, cost per task), not "feels good".
## Worked example idea
An assistant that drafts replies to support tickets. Define scope (draft only, a human sends), inputs, allowed tools, output schema, and success metrics (accepted without edit rate, harmful output rate, latency).
## Practice
Specify an AI feature with boundaries (what it must never do), tool permissions, an output contract and measurable success criteria with a target on a labeled test set.
## Evidence
Submit the specification, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- explicit scope and a human or system check wherever the model could cause harm;
- validated structured output with a failure path;
- tool permissions limited to what the task needs;
- measurable criteria with a test set and thresholds, plus cost and latency limits.
Critical misconceptions that fail the gate:
- trusting model output as verified fact in a correctness-critical or money path;
- giving an agent broad write permissions with no approval or limits.
## Tutor notes
- Tutor only. If the learner treats the model as deterministic, have them run the same prompt twice mentally and discuss what a test would need.
- Keep vendor details out; if the learner brings one, label it as vendor-specific and to be verified.
- Retest with a different feature, for example a code review summarizer or a data-entry extractor.
