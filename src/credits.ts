import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir } from './paths.ts';
import { AVERAGES, getSettings } from './settings.ts';
import { planPrice } from './settings.ts';
import type { Plan, Rates } from './settings.ts';
import { effectivePerms, isTeamAdmin } from './access.ts';
import { businessOf, getBusiness } from './business.ts';
import { getUser, readJson, setUserPlan, writeJson } from './users.ts';
import type { User } from './users.ts';

// Prepaid credits. 1 credit = 1 cent of the user's price. Every AI turn is charged to one paying wallet: the team's for a team
// learner or team author, else the user's own; platform admins pay from their own wallet too. A wallet has a balance and what was added last
// (for the alert percentage); every change is a line in wallet-history.jsonl.
export type Wallet = { balance: number; lastAdded: number; topUpAt: string | null };
export type Kind = 'free' | 'plan' | 'gift' | 'use';
export type Tokens = { input: number; written: number; cached: number; output: number };   // new input, cache writes, cache reads, output
// a plan request, or a custom amount ('custom'); askedBy 'member' = a team member (not a Team admin) asked for the team wallet.
// Requests stored before custom amounts have a plan and no kind or credits.
export type CreditRequest = { id: string; walletKey: string; userId: string; kind?: 'plan' | 'custom'; plan?: Plan; credits?: number; note?: string; askedBy?: 'member';
  at: string; status: 'pending' | 'approved' | 'declined'; handledAt?: string };
const amountOf = (r: CreditRequest): number => r.credits ?? r.plan?.credits ?? 0;
const labelOf = (r: CreditRequest): string => r.kind === 'custom' ? `Custom: ${amountOf(r)} credits` : r.plan?.name ?? '';

export class CreditError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const walletsFile = () => path.join(dataDir(), 'wallets.json');
const historyFile = () => path.join(dataDir(), 'wallet-history.jsonl');
const requestsFile = () => path.join(dataDir(), 'credit-requests.json');

export const round2 = (n: number) => Math.round(n * 100) / 100;
const userKey = (userId: string) => `user:${userId}`;
const teamKey = (teamId: string) => `team:${teamId}`;

// our cost of one turn in USD, from the model's four rates
export function costFor(r: Rates | undefined, t: Tokens): number {
  return r ? (t.input * r.input + t.written * r.written + t.cached * r.cached + t.output * r.output) / 1e6 : 0;
}

// credits for one turn: our cost plus the markup, in cents
export function creditsFor(model: string, t: Tokens): number {
  const s = getSettings();
  return round2(costFor(s.rates[model], t) * (1 + s.markupPercent / 100) * 100);
}

// what a number of credits buys at this install's average usage (tutor replies and graded answers, rounded down); null when a turn costs nothing
export function estimatesFor(credits: number) {
  const s = getSettings();
  const reply = creditsFor(s.tutorModel, AVERAGES.tutorReply), graded = creditsFor(s.gradingModel, AVERAGES.gradedAnswer);
  return { tutorReplies: reply > 0 ? Math.floor(credits / reply) : null, gradedAnswers: graded > 0 ? Math.floor(credits / graded) : null };
}

// replies and answers one credit buys (for a custom amount typed on the page), and tutor replies per lesson
export function perCredit() {
  const s = getSettings();
  const reply = creditsFor(s.tutorModel, AVERAGES.tutorReply), graded = creditsFor(s.gradingModel, AVERAGES.gradedAnswer);
  return { tutorReplies: reply > 0 ? 1 / reply : null, gradedAnswers: graded > 0 ? 1 / graded : null, repliesPerLesson: AVERAGES.tutorRepliesPerLesson };
}

const readWallets = () => readJson<Record<string, Wallet>>(walletsFile(), {});
const EMPTY: Wallet = { balance: 0, lastAdded: 0, topUpAt: null };

// what a charge was for: the course, and the run, lesson or build it belongs to. Recorded on the usage line and the wallet history line.
export type SpendKind = 'tutor' | 'thread-ask' | 'thread-explain' | 'thread-reason' | 'grade' | 'variant' | 'week' | 'drill' | 'build';
export type Spend = { courseId: string; kind: SpendKind; enrollmentId?: string; itemId?: string; buildId?: string };

type Who = { userId?: string; note?: string; courseId?: string; enrollmentId?: string; itemId?: string; buildId?: string; spend?: SpendKind };

// changes a wallet and logs it; an addition also becomes "what was added last"
function change(key: string, delta: number, kind: Kind, who: Who = {}): Wallet {
  const wallets = readWallets();
  const w = wallets[key] ?? EMPTY;
  const next: Wallet = { balance: round2(w.balance + delta), lastAdded: delta > 0 ? delta : w.lastAdded, topUpAt: delta > 0 ? new Date().toISOString() : w.topUpAt };
  writeJson(walletsFile(), { ...wallets, [key]: next });
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.appendFileSync(historyFile(), JSON.stringify({ key, at: new Date().toISOString(), delta, kind, ...who }) + '\n');
  return next;
}

// a wallet that does not exist yet is created with its free start (once; existing users and teams get it the first time they are seen)
function walletOf(key: string, freeStartUsd: number): Wallet {
  const w = readWallets()[key];
  if (w) return w;
  writeJson(walletsFile(), { ...readWallets(), [key]: EMPTY });
  const credits = round2(freeStartUsd * 100);
  return credits > 0 ? change(key, credits, 'free') : EMPTY;
}

const userWallet = (u: User): Wallet => walletOf(userKey(u.id), getSettings().freeStartUser);
const teamWallet = (teamId: string): Wallet => walletOf(teamKey(teamId), getSettings().freeStartTeam);

// who pays for this user's AI: a platform admin always their own wallet (they top it up themselves)
type Payer = { key: string; wallet: Wallet; team: { id: string; name: string } | null };
function payerOf(u: User): Payer | null {
  const own = userWallet(u);
  if (u.admin) return { key: userKey(u.id), wallet: own, team: null };
  const perms = effectivePerms(u);
  const b = perms.teamLearner || perms.teamAuthor ? businessOf(u.id) : null;
  return b ? { key: teamKey(b.id), wallet: teamWallet(b.id), team: { id: b.id, name: b.name } } : { key: userKey(u.id), wallet: own, team: null };
}

// what the page shows: the paying wallet, and whether this user may ask for more credits
export function creditsJson(u: User) {
  const p = payerOf(u);
  if (!p) return null;
  const pending = readRequests().find((r) => r.walletKey === p.key && r.status === 'pending');
  return { balance: p.wallet.balance, lastAdded: p.wallet.lastAdded, topUpAt: p.wallet.topUpAt, alertPercent: getSettings().alertPercent,
    team: p.team?.name ?? null, canRequest: !p.team || isTeamAdmin(u), pending: pending ? { plan: labelOf(pending), at: pending.at } : null,
    perCredit: perCredit() };
}

export const outOfCredits = (u: User): boolean => (payerOf(u)?.wallet.balance ?? 1) <= 0;

// throws 402 before an AI turn starts when the paying wallet is empty
export function needCredits(userId: string | undefined): void {
  const u = getUser(userId);
  if (u && outOfCredits(u)) throw Object.assign(new Error('no-credits'), { status: 402 });
}

// charges one finished AI turn to the paying wallet; returns the credits used
export function chargeTurn(u: User, model: string, t: Tokens, spend?: Spend): number {
  const p = payerOf(u);
  if (!p) return 0;
  const credits = creditsFor(model, t);
  if (credits > 0) change(p.key, -credits, 'use', { userId: u.id, note: model, ...(spend ? { courseId: spend.courseId, spend: spend.kind, enrollmentId: spend.enrollmentId, itemId: spend.itemId, buildId: spend.buildId } : {}) });
  return credits;
}

type HistoryLine = { key: string; at: string; delta: number; kind: Kind } & Who;
export const readHistory = (): HistoryLine[] =>
  fs.existsSync(historyFile()) ? fs.readFileSync(historyFile(), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];

// credits each user used this calendar month (UTC), wherever they were charged
export function usedThisMonth(): Record<string, number> {
  const month = new Date().toISOString().slice(0, 7);
  const used: Record<string, number> = {};
  for (const h of readHistory()) if (h.kind === 'use' && h.userId && h.at.startsWith(month)) used[h.userId] = round2((used[h.userId] ?? 0) - h.delta);
  return used;
}

export const userCredits = (u: User): number | null => userWallet(u)?.balance ?? null;
export const teamCredits = (teamId: string): { balance: number; lastAdded: number } => teamWallet(teamId);

/* ---------- plans and requests ---------- */
const readRequests = () => readJson<CreditRequest[]>(requestsFile(), []);

// the user (or their Team admin, for a team wallet) asks for a plan; the admin approves later
export function requestPlan(u: User, planId: unknown): CreditRequest {
  const p = payerOf(u);
  if (!p) throw new CreditError(400, 'Admins do not need credits.');
  if (p.team && !isTeamAdmin(u)) throw new CreditError(403, 'Ask your Team admin to add credits.');
  const plan = getSettings().plans.find((x) => x.id === planId);
  if (!plan) throw new CreditError(404, 'plan not found');
  return addRequest(p.key, u, { kind: 'plan', plan, credits: plan.credits });
}

// a custom amount; a team member (not a Team admin) may ask for the team wallet too
export function requestCustom(u: User, credits: unknown, note: unknown): CreditRequest {
  const p = payerOf(u);
  if (!p) throw new CreditError(400, 'Admins do not need credits.');
  if (typeof credits !== 'number' || !Number.isFinite(credits) || credits < 1 || credits > 1_000_000) throw new CreditError(400, 'Enter a number of credits from 1 to 1,000,000.');
  if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > 200)) throw new CreditError(400, 'The note can be up to 200 characters.');
  const text = typeof note === 'string' ? note.trim() : '';
  return addRequest(p.key, u, { kind: 'custom', credits: round2(credits), ...(text ? { note: text } : {}), ...(p.team && !isTeamAdmin(u) ? { askedBy: 'member' as const } : {}) });
}

// one waiting request per wallet
function addRequest(walletKey: string, u: User, what: Pick<CreditRequest, 'kind' | 'plan' | 'credits' | 'note' | 'askedBy'>): CreditRequest {
  if (readRequests().some((r) => r.walletKey === walletKey && r.status === 'pending')) throw new CreditError(409, 'There is already a request waiting for the admin.');
  const r: CreditRequest = { id: crypto.randomBytes(5).toString('hex'), walletKey, userId: u.id, ...what, at: new Date().toISOString(), status: 'pending' };
  writeJson(requestsFile(), [...readRequests(), r]);
  return r;
}

export const FREE_START = 'Free start';

// a brand-new user who picked a paid plan on the main page: the plan becomes a pending request for their paying wallet (the admin approves);
// no plan, an unknown plan or a team paying (invite code) leaves just the free start
export function startPlan(u: User, planId: unknown, teamPays: boolean): void {
  const plan = teamPays ? undefined : getSettings().plans.find((x) => x.id === planId);
  if (plan) requestPlan(u, plan.id);
  setUserPlan(u.id, plan?.name ?? FREE_START);
}

export function handleRequest(id: string, approve: boolean): void {
  const requests = readRequests();
  const r = requests.find((x) => x.id === id);
  if (!r) throw new CreditError(404, 'request not found');
  if (r.status !== 'pending') throw new CreditError(409, 'That request was already handled.');
  if (approve) change(r.walletKey, amountOf(r), 'plan', { userId: r.userId, note: labelOf(r) });
  if (r.kind !== 'custom' && r.plan) {
    if (approve) setUserPlan(r.userId, r.plan.name);
    else if (getUser(r.userId)?.plan === r.plan.name) setUserPlan(r.userId, FREE_START);   // the plan chosen at sign-up was not granted
  }
  writeJson(requestsFile(), requests.map((x) => x === r ? { ...r, status: approve ? 'approved' : 'declined', handledAt: new Date().toISOString() } : x));
}

// pending first, then the latest handled ones
export function requestsJson() {
  const rows = readRequests().map((r) => requestRow(r));
  return [...rows.filter((r) => r.status === 'pending'), ...rows.filter((r) => r.status !== 'pending').reverse().slice(0, 20)];
}

function requestRow(r: CreditRequest) {
  const wallet = r.walletKey.startsWith('team:') ? { kind: 'team' as const, name: getBusiness(r.walletKey.slice(5))?.name ?? '' } : { kind: 'user' as const, name: getUser(r.walletKey.slice(5))?.name ?? '' };
  return { id: r.id, wallet, by: getUser(r.userId)?.name ?? '', kind: r.kind ?? 'plan', plan: r.plan ?? null, credits: amountOf(r), price: r.plan ? planPrice(r.plan) : round2(amountOf(r) / 100),
    note: r.note ?? null, askedByMember: r.askedBy === 'member', at: r.at, status: r.status, handledAt: r.handledAt ?? null };
}

// what a Team admin sees: the waiting asks of their team's members
export function memberRequestsJson(teamId: string) {
  return readRequests().filter((r) => r.walletKey === teamKey(teamId) && r.askedBy === 'member' && r.status === 'pending').map(requestRow);
}

// a Team admin can only turn down a member's ask for their own team; the platform admin approves
export function declineMemberRequest(teamId: string, id: string): void {
  const requests = readRequests();
  const r = requests.find((x) => x.id === id && x.walletKey === teamKey(teamId) && x.askedBy === 'member');
  if (!r) throw new CreditError(404, 'request not found');
  if (r.status !== 'pending') throw new CreditError(409, 'That request was already handled.');
  writeJson(requestsFile(), requests.map((x) => x === r ? { ...r, status: 'declined' as const, handledAt: new Date().toISOString() } : x));
}

// the admin gives credits to a user or a team
export function gift(target: { userId?: string; teamId?: string }, credits: unknown): void {
  if (typeof credits !== 'number' || !Number.isFinite(credits) || credits <= 0) throw new CreditError(400, 'Enter a number of credits above 0.');
  if (target.teamId) {
    if (!getBusiness(target.teamId)) throw new CreditError(404, 'team not found');
    teamWallet(target.teamId);
    change(teamKey(target.teamId), round2(credits), 'gift');
    return;
  }
  const u = getUser(target.userId);
  if (!u) throw new CreditError(404, 'user not found');
  userWallet(u);
  change(userKey(u.id), round2(credits), 'gift', { userId: u.id });
}
