# Week 17: LLM and agent fundamentals
## Outcomes
- Explain what an LLM can and cannot be relied on to do, in architectural terms.
- Specify an AI feature with boundaries and measurable success criteria.
- Design tool use and structured output so failures are contained.
## Key terms (teach before asking)
- **LLM and prompt**: a large language model predicts likely next text from the instructions and data you give it (the prompt). Example: chat assistant: "Summarize this email" plus the email text.
- **Token**: the chunk of text a model reads and writes (a few characters); cost and latency are counted in tokens. Example: one short email is about 300 tokens.
- **Context window**: the maximum tokens a model can see at once, input plus output. Example: a 100k window cannot take a 500-page manual in one prompt.
- **Hallucination**: fluent output that is false or invented, stated confidently. Example: chat assistant: cites a book that does not exist.
- **Structured output**: asking for a fixed format (such as JSON matching a schema) so code can validate it, with reject or repair when it fails. Example: chat assistant: {"sentiment":"positive|negative"}, rejected if it contains anything else.
- **Tool call**: the model proposes calling a function with arguments; your code validates and executes it. Example: chat assistant proposes get_weather("Paris"); the system runs it.
- **Agent loop**: the model repeats plan, act, observe until done or a step limit or budget stops it. Example: assistant searches, reads, searches again, then answers - at most 8 steps.
- **Labeled test set**: a sample of real inputs with the known right answers, used to measure quality as a number. Example: 200 emails with the correct sentiment; target accuracy 92%.

## Learn
- How LLM systems behave: they predict plausible text; output is non-deterministic and can be confidently wrong; no built-in guarantee of truth.
- Model limitations: hallucination, stale knowledge, sensitivity to prompt wording, inconsistency across versions.
- Context windows: limited input, cost and latency grow with size, relevant information can be lost in long contexts.
- Context engineering: what goes in, in what order, what is retrieved, what is summarized, what is left out.
- Structured outputs: schemas, validation, and a repair or reject path when output does not parse.
- Tool use: the model proposes a call, the system executes it; permissions, argument validation, timeouts, idempotency for side effects.
- Agents: loops of plan, act, observe; step limits, budgets, stop conditions, human approval for risky actions.
- Cost and latency: tokens in and out, model size tradeoffs, caching, batching.
- Success criteria: measurable on a labeled sample (accuracy, refusal rate, latency, cost per task), not "feels good".
- Vendor-specific details change fast; verify current documentation and keep fundamentals separate from vendor facts.

## Worked example idea
An assistant that drafts replies to support tickets. Define scope (draft only, a human sends), inputs, allowed tools, output schema, and success metrics (accepted without edit rate, harmful output rate, latency).
## Practice
- **Deliverable**: a specification of an AI feature.
- **Format and size**: 1 page: purpose (2 lines); a never-do list (3-5 items); tool permissions as a table: tool | allowed arguments | needs human approval?; the output schema (field names and types); 3-4 success metrics each with a target on a labeled test set.
- **Format example (different topic)**: "Never: send an email without human approval. Tool: get_weather(city) | read-only | no approval. Metric: accuracy 92% on 200 labeled emails".
- **Judged on**: boundaries are explicit, outputs are validated, and success is a measured number.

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
