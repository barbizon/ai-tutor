import path from 'node:path';
import { dataDir } from './paths.ts';
import { readJson, writeJson } from './users.ts';

// chosen once by the admin: which model runs each kind of AI turn, what each model costs us (USD per 1M tokens), the markup on top of
// that cost, the free starts (USD of credits), the low-credit alert and the plans users can pick. A plan's price is its credits in dollars
// (1 credit = 1 cent) minus its discount.
export type Rates = { input: number; written: number; cached: number; output: number };   // new input, cache write, cache read, output
export type Plan = { id: string; name: string; credits: number; discountPercent: number };
export type Settings = { tutorModel: string; gradingModel: string; builderModel: string;
  learnerCourseLimit: number | null; authorCreateLimit: number | null;      // null = no limit
  rates: Record<string, Rates>; markupPercent: number; freeStartUser: number; freeStartTeam: number; alertPercent: number; plans: Plan[] };
export const MODELS = ['haiku', 'sonnet', 'opus'];
export const RATE_KINDS = ['input', 'written', 'cached', 'output'] as const;

// list prices of Haiku 5.5, Sonnet 5.5 and Opus 5.5 (USD per 1M tokens); the CLI writes its cache with the 1-hour TTL, which costs 2x input
export const LIST_RATES: Record<string, Rates> = {
  haiku: { input: 0.1, written: 0.2, cached: 0.01, output: 0.5 },
  sonnet: { input: 2, written: 4, cached: 0.1, output: 10 },
  opus: { input: 4, written: 8, cached: 0.2, output: 20 },
};
const DEFAULTS: Settings = { tutorModel: 'haiku', gradingModel: 'sonnet', builderModel: 'sonnet', learnerCourseLimit: null, authorCreateLimit: null,
  rates: LIST_RATES, markupPercent: 200, freeStartUser: 0.3, freeStartTeam: 0, alertPercent: 30,
  plans: [{ id: 'starter', name: 'Starter', credits: 500, discountPercent: 0 }, { id: 'plus', name: 'Plus', credits: 2000, discountPercent: 10 }, { id: 'pro', name: 'Pro', credits: 5000, discountPercent: 20 }] };

// measured averages of this install, in one place: the Pricing examples, the plan estimates and the "what you get" sentences read them.
// The new tokens of a turn are written to the CLI's cache, so they cost the cache-write price. A lesson is not counted anywhere in the usage log, so
// tutor replies per lesson is an assumption, and so are the 3 replies a steps lesson gets from "ask the tutor" threads.
const TURN = { input: 0, written: 5000, cached: 5000, output: 1000 };
export const AVERAGES = { tutorReply: TURN, gradedAnswer: TURN, courseBuild: { input: 0, written: 350000, cached: 0, output: 100000 }, tutorRepliesPerLesson: 20, askRepliesPerLesson: 3 };

const file = () => path.join(dataDir(), 'settings.json');
const round2 = (n: number) => Math.round(n * 100) / 100;

// the price of a plan in USD: its credits as dollars minus the discount
export const planPrice = (p: { credits: number; discountPercent?: number }): number => round2(p.credits / 100 * (1 - (p.discountPercent ?? 0) / 100));

// stored rates may hold nulls or miss the cache-write rate (older installs): null = the list price, a missing write rate = 2x that model's input rate
function resolveRates(stored: Record<string, Partial<Record<keyof Rates, number | null>>> | undefined): Record<string, Rates> {
  return Object.fromEntries(MODELS.map((m) => {
    const d = LIST_RATES[m], s = stored?.[m] ?? {};
    const input = s.input ?? d.input;
    return [m, { input, written: s.written ?? (s.input != null ? input * 2 : d.written), cached: s.cached ?? d.cached, output: s.output ?? d.output }];
  }));
}

type Stored = Partial<Omit<Settings, 'rates' | 'plans'>> & { rates?: Parameters<typeof resolveRates>[0]; margin?: number; plans?: (Partial<Plan> & { price?: string })[] };

export function getSettings(): Settings {
  const stored = readJson<Stored>(file(), {});
  // an older install stored a margin (times the cost) and free starts as AI cost: 3 = 200%, and the free start becomes what the user gets
  const old = stored.markupPercent === undefined && typeof stored.margin === 'number' ? stored.margin : null;
  const { rates: _r, margin: _m, plans, ...rest } = stored;
  return { ...DEFAULTS, ...rest,
    ...(old !== null ? { markupPercent: round2((old - 1) * 100), freeStartUser: round2((stored.freeStartUser ?? 0.1) * old), freeStartTeam: round2((stored.freeStartTeam ?? 0) * old) } : {}),
    rates: resolveRates(stored.rates),
    plans: plans ? plans.map((p) => ({ id: String(p.id), name: String(p.name), credits: Number(p.credits), discountPercent: p.discountPercent ?? 0 })) : DEFAULTS.plans };
}

export function saveSettings(s: Settings): void {
  writeJson(file(), s);
}
