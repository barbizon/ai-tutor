# Week 11: Security architecture
## Outcomes
- Distinguish authentication from authorization and apply both at the right layers.
- Threat-model a system and rank mitigations.
- Handle secrets, encryption and dependencies safely.
## Learn
- Authentication (who are you) vs authorization (what may you do); token types, session handling, expiry and revocation.
- Authorization models: RBAC, ABAC, resource ownership checks; enforce on the server for every request and object.
- Threat modeling (STRIDE as a checklist): spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege; trust boundaries and data flow diagrams.
- Least privilege for users, services and CI; short-lived credentials.
- Encryption: in transit (TLS), at rest, key management and rotation; what encryption does not protect against.
- Secrets: never in code or images, central store, rotation, scoped access.
- Multi-tenancy isolation: tenant ID enforced in every query, row-level security, per-tenant keys where needed; the classic risk is broken object-level authorization.
- Input handling: injection, SSRF, deserialization; validate at trust boundaries.
- Supply chain: dependency pinning, scanning, signed artifacts, minimal images.
- Audit logging for security-relevant actions.
## Worked example idea
A multi-tenant invoicing API. Draw the trust boundaries, list threats per boundary, and show one broken authorization case (changing an invoice ID in the URL) and the fix: tenant-scoped query plus ownership check.
## Practice
Threat-model a multi-tenant API: data flow with trust boundaries, ranked threats, and a mitigation, owner and detection method for each.
## Evidence
Submit the threat model, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- authentication and authorization separated, with object-level checks on the server;
- tenant isolation enforced at the data layer, not only in the UI or gateway;
- threats ranked with reasons, mitigations that match each threat;
- secrets, encryption and dependency handling with rotation or scanning named;
- audit logging for sensitive actions.
Critical misconceptions that fail the gate:
- trusting client-supplied tenant or user IDs for access decisions;
- secrets in source control or client-side code;
- authentication treated as sufficient for authorization.
## Tutor notes
- Tutor only. If STRIDE is used mechanically, ask which threat would hurt this business most and why.
- For tenant isolation, ask: "what stops tenant A from reading tenant B's row if a developer forgets one WHERE clause?"
- Do not require exact tool names; mechanisms matter.
- Retest with a different system, for example a document-sharing app or an admin console.
