import path from 'node:path';
import { dataDir } from './paths.ts';
import { readJson, writeJson } from './users.ts';

// chosen once by the admin: which model runs each kind of AI turn, what each model costs us (USD per 1M tokens, null = not filled in),
// the margin, the free starts, the low-credit alert and the plans users can pick
export type Rates = { input: number | null; cached: number | null; output: number | null };
export type Plan = { id: string; name: string; credits: number; price: string };
export type Settings = { tutorModel: string; gradingModel: string; builderModel: string;
  learnerCourseLimit: number | null; authorCreateLimit: number | null;      // null = no limit
  rates: Record<string, Rates>; margin: number; freeStartUser: number; freeStartTeam: number; alertPercent: number; plans: Plan[] };
export const MODELS = ['haiku', 'sonnet', 'opus'];
export const RATE_KINDS = ['input', 'cached', 'output'] as const;
const noRates = (): Record<string, Rates> => Object.fromEntries(MODELS.map((m) => [m, { input: null, cached: null, output: null }]));
const DEFAULTS: Settings = { tutorModel: 'haiku', gradingModel: 'sonnet', builderModel: 'sonnet', learnerCourseLimit: null, authorCreateLimit: null,
  rates: noRates(), margin: 3, freeStartUser: 0.1, freeStartTeam: 0, alertPercent: 30,
  plans: [{ id: 'starter', name: 'Starter', credits: 500, price: '$5' }, { id: 'plus', name: 'Plus', credits: 2000, price: '$18' }, { id: 'pro', name: 'Pro', credits: 5000, price: '$40' }] };

const file = () => path.join(dataDir(), 'settings.json');

export function getSettings(): Settings {
  const stored = readJson<Partial<Settings>>(file(), {});
  return { ...DEFAULTS, ...stored, rates: { ...DEFAULTS.rates, ...stored.rates } };
}

export function saveSettings(s: Settings): void {
  writeJson(file(), s);
}
