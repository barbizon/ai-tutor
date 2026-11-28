# Credits and plans (version 1, no payments) — design

## Why
The owner pays for the AI and must never lose money on it. Users pay as they use, prepaid: a credit balance goes down with
every AI turn and AI stops at 0. Very simple for every role. No payment provider yet.

## Money model
- 1 credit = 1 cent of the user's price.
- Admin → Settings → Advanced: AI prices: the AI cost per 1M tokens for each model (haiku, sonnet, opus), four rates each: new
  input, cache write, cache read, output (USD). Defaults are the list prices of Haiku/Sonnet/Opus 5.5 (input 0.10/2/4,
  output 0.50/10/20, cache read 0.1× input, cache write 2× input, the CLI's 1-hour cache); an empty or null rate means the
  list price. A stored install without a write rate gets 2× its input rate. "Reset to list prices" restores them.
- Pricing: a markup in percent, "I charge N% on top of my AI cost" (default 200 = ×3). An older `margin` m migrates to
  (m − 1) × 100.
- Every AI turn: cost = new × input + written × write + cached × read + output × output-rate for the turn's model. The Claude
  CLI usage event carries `input` (input_tokens only), `written` (cache_creation_input_tokens), `cached`, `output`;
  usage.jsonl lines store all four. Token displays treat written as part of the new tokens. Credits used =
  cost × (1 + markup ÷ 100) × 100 (cents), kept with 2 decimals; deducted from the paying wallet right after the turn.
- Course building turns are charged the same way to the author's paying wallet.

## Wallets
- Every user has a wallet; every team has a wallet. A user who is a team member (has the team learner or team author
  permission in a team) pays from the team wallet; everyone else from their own. Platform admins: no charge.
- A wallet: balance (credits), lastAdded (credits added last time, for the alert percentage), history lines
  {at, delta, kind: 'free' | 'plan' | 'gift' | 'use', note}.
- Free start: on first sign-in a user gets "Free start for a new user" from Settings, in dollars of credits (default $0.30
  = 30 credits at 100 credits per dollar). Once per user. A new team gets "Free start for a new team" (default $0). The
  card shows "= N credits, costs you $X" (X = dollars ÷ (1 + markup)). An older free start (AI cost) migrates to dollars × margin.
- At 0 (or below): AI routes refuse with 402 `no-credits` (replaces `no-tokens`); a turn that started with credit may end
  slightly below 0 — that is accepted. Non-AI features keep working.
- The monthly token allowance (monthlyTokens, tokenAllowance, the token meter and banner) is replaced by credits. Course
  limits stay.

## Plans (choose, no payment)
- Admin → Settings → Plans: a list of plans {name, credits, discount %}; the price is credits ÷ 100 dollars minus the
  discount (1 credit = 1 cent), shown everywhere as "$18 (10% off)". Defaults: Starter 500 (no discount), Plus 2,000 (10%),
  Pro 5,000 (20%). Admin can add, edit, remove. The old free-text price is dropped.
- Settings are split into cards (AI on this computer, Models, Pricing, Plans, Course limits, Advanced: AI prices), each with
  its own Save. Under Pricing, live examples computed from the current rates and markup: a tutor reply (5,000 new + 5,000
  cached + 1,000 output tokens), a graded answer (same), a course build (350,000 new + 100,000 output) and how many tutor
  replies the free start covers.
- A user (or a Team admin for the team wallet) opens "Add credits" (from the sidebar balance), sees the plans as cards and
  picks one → a request {who, wallet, plan, at, status: 'pending'} is stored. The page says "Request sent. Credits are
  added when the admin confirms." A pending request shows until handled.
- Admin sees pending requests (Admin page: a "Credit requests" list with Approve / Decline) → Approve adds the plan's
  credits (kind 'plan'), Decline closes it. Admin can also gift any amount to any user or team (kind 'gift').
- Team members (non Team admins) never see plans; they can ask for an amount (see Asking for more credits).

## What users get for their money
- Averages (one place, `AVERAGES` in src/settings.ts, also sent to Admin → Settings as `averages`): a tutor reply and a graded
  answer (5,000 written + 5,000 cached + 1,000 output tokens), a course build (350,000 written + 100,000 output) and 20 tutor
  replies per lesson (an assumption: the usage log does not count lessons).
- Admin → Settings, a card after Plans: one row per plan plus "Per $1 (100 credits)": price the user pays, credits, ≈ tutor
  replies, ≈ graded answers, ≈ course builds (only if ≥ 1), your AI cost (credits ÷ 100 ÷ (1 + markup)), your profit. Live from the
  rates, markup, models and plan inputs, same math as the Pricing examples. Note: "Estimates from this install's average usage."
- Plans JSON (`/api/plans`, `/api/public-plans`) carries `estimates: { tutorReplies, gradedAnswers }` (rounded down, null when a
  turn costs nothing) and `repliesPerLesson`; `/api/credits` carries `perCredit` for the custom amount typed on the page.
- Add credits shows "≈ N tutor replies or ≈ M graded answers" on each plan card. Hovering, focusing or choosing a card, typing a
  custom amount, or picking a plan on the sign-in strip shows one plain sentence ("With 2,000 credits you can have about 4,000
  tutor replies — roughly 200 lessons with the tutor — or get about 200 open answers graded."), rounded generously
  (`estimateSentence` in public/util.js).

## Asking for more credits
- Add credits has "Ask for a different amount": credits (1 to 1,000,000) and an optional note (200 characters) → a request
  `{kind: 'custom', credits, note}`; the price is credits ÷ 100 dollars. Approve adds exactly those credits (history kind `plan`,
  note "Custom: 750 credits"); a custom amount does not change the user's plan. The admin sees "Custom: 750 credits ($7.50)" and the note.
- A team member (team learner or author, not Team admin) asks the same way for the team wallet; the request is marked
  `askedBy: member`. The Team admin sees waiting ones on My Team under "Credit requests from members" and can only Decline; the
  platform admin sees it in Credit requests ("asked by Max for team Acme") and approves or declines. The member gets no plan cards.
- One pending request per wallet (plan or custom, member or not). With one waiting, a member sees "Your team already asked for
  more credits on <date>", others "Request sent".
- The credits strip (and the low-credit banner) reads "Ask for more credits" for everyone but admins when the balance is at or
  below the alert % or 0, and opens Add credits.

## Always visible
- Sidebar bottom on every page for every logged-in non-admin: "Credits: 420" (team members: "Team credits: 420"),
  a thin bar of balance ÷ lastAdded, amber at or below the alert %, red at 0; a click opens Add credits (or, for a team
  member, nothing but a tooltip). The course screen top tools show the same as a chip.
- Updated after every AI reply (session JSON and GET /api/credits return the paying wallet: balance, lastAdded, team?).
- Alert: Admin → Settings "Warn when credits fall below X%" (default 30). A banner once per top-up when balance ≤ X% of
  lastAdded; at 0 the banner says how to continue.
- Admins see balances: Admin → Users (each user's own wallet), Teams (each team's wallet); My Team shows the team balance
  and credits used per member this month.

## Out of scope (later)
Online payment and auto top-up, monthly subscriptions, marketplace / paid courses, per-feature prices.

## Credits per course and estimates
- Every charge records what it was for: `courseId`, `enrollmentId` (run), `itemId` (lesson or exam) and a kind: `tutor`, `thread-ask`,
  `thread-explain`, `thread-reason`, `grade`, `variant`, `build` (+ `buildId`). Written on the usage.jsonl line (`kind`) and the wallet
  `use` line (`spend`); admins are recorded the same way. Lines from before have no courseId and are ignored.
- `src/spend.ts`: `creditsByCourse(courseId)` gives total (builds included), build part, per learner, per run, per lesson and the
  averages (per learner, per lesson = one learner in one lesson, per finished run = run at the completed position; builds are not
  counted in the learning numbers); `creditsByUser(userId)` gives credits per course.
- UI: Course insights "Credits used" block (total, per learner, per lesson, per finished course, estimated against actual); Credits chip in
  the Course tools bar (owners, admins, approvers); "Credits N" in each member's course line on My Team.
- Estimate: `data/course-estimates.json` `{courseId: {credits, basis, at, runs?}}`, saved on builder publish, course upload, and at startup for
  courses without one. Structure: chat lesson = `tutorRepliesPerLesson` (20) tutor replies; steps lesson = open steps x graded answer
  (grading model) + `askRepliesPerLesson` (3) tutor replies; exam = 2 graded answers; choice, short, explain free; rounded up. Measured:
  with 3 or more finished runs with spend, the average per finished run (computed on read from a cached parse of usage.jsonl, not saved).
  The saved structure estimate uses the prices at publish time.
- `estimatedCredits` and `estimateBasis` are on `/api/courses`, `/api/courses/:id` (plus `creditsUsed` for owners and approvers, else null) and
  `/api/latest-courses`. Chips "≈ 180 credits" on All courses, assigned not-started cards, the syllabus hero; " · ≈180 credits" in "Just added".
  Start page: "This course needs about 180 credits. You have 420."; when the estimate is above the balance a warning and an "Ask for more
  credits" link; starting is never blocked. Admins see no note.
