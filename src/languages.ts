// The course languages. One line here adds a language (the picker list in public/util.js mirrors it).
export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Русский' },
  { code: 'he', name: 'עברית' },
] as const;

export type Language = typeof LANGUAGES[number]['code'];

export const DEFAULT_LANGUAGE: Language = 'en';

export const isLanguage = (v: unknown): v is Language => LANGUAGES.some((l) => l.code === v);

// the English name, for the prompts ("Course language: Russian")
const ENGLISH_NAMES: Record<Language, string> = { en: 'English', ru: 'Russian', he: 'Hebrew' };
export const englishName = (l: Language): string => ENGLISH_NAMES[l];
