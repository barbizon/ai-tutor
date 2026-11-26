# Week 11: Security architecture
## Outcomes
- Distinguish authentication from authorization and apply both at the right layers.
- Threat-model a system and rank mitigations.
- Handle secrets, encryption and dependencies safely.
## Key terms (teach before asking)
- **Authentication vs authorization**: authentication: who are you; authorization: what are you allowed to do. Example: library: logging in with a card is authentication; "only librarians can waive fines" is authorization.
- **Multi-tenancy**: one deployment serves many customer organizations (tenants), whose data must stay invisible to one another. Example: library software shared by 50 libraries: library A never sees library B's members.
- **Trust boundary and data flow diagram**: a trust boundary is a line where data passes between zones of different trust (browser to server); a data flow diagram shows who sends what where, with those lines drawn. Example: library: browser (untrusted) | API | database (trusted).
- **Threat model and STRIDE**: a list of what could go wrong at each boundary, found with the six STRIDE questions: spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege. Example: library: tampering - a member edits the due date in the request.
- **Broken object-level authorization**: the server checks you are logged in but not that the object (invoice, loan) belongs to you. Example: library: GET /loans/123 returns someone else's loan after changing the number. Fix: query by loan ID and member ID.
- **Least privilege**: give each user, service or build job only the access it needs, for as short as needed. Example: library: the email service can read member emails, nothing else.
- **Secret and key rotation**: a secret is a password, token or key; it lives in a secret store, never in code, and is replaced regularly. Example: library: the database password is fetched at start-up and rotated every 90 days.
- **Audit log**: a tamper-resistant record of who did what and when, for security-relevant actions. Example: library: "librarian L waived fine F at 10:02".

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
- **Deliverable**: a threat model of a multi-tenant API.
- **Format and size**: (a) a data flow in 5-8 lines or a small diagram with trust boundaries marked; (b) a table of 5-8 ranked threats: threat (with its STRIDE letter) | boundary | mitigation | owner | how it is detected.
- **Format example (different topic)**: "Threat: member edits loan ID in the URL (E) | browser/API | query by loan and member ID | API team | audit-log alert on 403 spikes".
- **Judged on**: threats are ranked with a reason; every row has mitigation, owner and detection; tenant isolation is enforced on the server.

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
