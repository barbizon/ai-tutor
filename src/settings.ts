import path from 'node:path';
import { dataDir } from './paths.ts';
import { readJson, writeJson } from './users.ts';

// chosen once by the admin: the engine (claude or codex), which model runs each kind of AI turn, and the monthly token allowance per user
export type Settings = { engine: 'claude' | 'codex'; tutorModel: string; gradingModel: string; builderModel: string; monthlyTokens: number };
export const MODELS = ['haiku', 'sonnet', 'opus'];
const DEFAULTS: Settings = { engine: 'claude', tutorModel: 'haiku', gradingModel: 'sonnet', builderModel: 'sonnet', monthlyTokens: 2000000 };

const file = () => path.join(dataDir(), 'settings.json');

export function getSettings(): Settings {
  return { ...DEFAULTS, ...readJson<Partial<Settings>>(file(), {}) };
}

export function saveSettings(s: Settings): void {
  writeJson(file(), s);
}
