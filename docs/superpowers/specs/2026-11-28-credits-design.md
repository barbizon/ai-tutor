# Credits and plans (version 1, no payments) — design

## Why
The owner pays for the AI and must never lose money on it. Users pay as they use, prepaid: a credit balance goes down with
every AI turn and AI stops at 0. Very simple for every role. No payment provider yet.

## Money model
- 1 credit = 1 cent of the user's price.
- Admin → Settings: the AI cost per 1M tokens for each model (haiku, sonnet, opus), three rates each: new input, cached
  input, output (USD); and a margin (e.g. 3). Defaults: empty rates = cost 0 (the admin must fill them; Settings shows a
  warning while any rate of a model in use is empty).
- Every AI turn: cost = new-input × rate + cached × cached-rate + output × output-rate for the turn's model (from the usage
  the CLI reports, as recorded today in usage.jsonl — extend each line with model and cached). Credits used =
  cost × margin × 100 (cents), kept with 2 decimals; deducted from the paying wallet right after the turn.
- Course building turns are charged the same way to the author's paying wallet.

## Wallets
- Every user has a wallet; every team has a wallet. A user who is a team member (has the team learner or team author
  permission in a team) pays from the team wallet; everyone else from their own. Platform admins: no charge.
- A wallet: balance (credits), lastAdded (credits added last time, for the alert percentage), history lines
  {at, delta, kind: 'free' | 'plan' | 'gift' | 'use', note}.
- Free start: on first sign-in a user gets free credits worth "Free start (AI cost, USD)" from Settings — default 0.10 —
  converted with the margin (0.10 × margin × 100 credits). Once per user. A new team gets "Free start for a team (USD)",
  default 0.
- At 0 (or below): AI routes refuse with 402 `no-credits` (replaces `no-tokens`); a turn that started with credit may end
  slightly below 0 — that is accepted. Non-AI features keep working.
- The monthly token allowance (monthlyTokens, tokenAllowance, the token meter and banner) is replaced by credits. Course
  limits stay.

## Plans (choose, no payment)
- Admin → Settings → Plans: a list of plans {name, credits, price label (text, e.g. "$5")}; defaults: Starter 500 "$5",
  Plus 2,000 "$18", Pro 5,000 "$40". Admin can add, edit, remove.
- A user (or a Team admin for the team wallet) opens "Add credits" (from the sidebar balance), sees the plans as cards and
  picks one → a request {who, wallet, plan, at, status: 'pending'} is stored. The page says "Request sent. Credits are
  added when the admin confirms." A pending request shows until handled.
- Admin sees pending requests (Admin page: a "Credit requests" list with Approve / Decline) → Approve adds the plan's
  credits (kind 'plan'), Decline closes it. Admin can also gift any amount to any user or team (kind 'gift').
- Team members (non Team admins) never see plans; at 0 they see "Ask your Team admin to add credits".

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
