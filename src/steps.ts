import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import type { Course, Item } from './courses.ts';

export type RubricStep = { name: string; max: number; guidance?: string };
type Base = { id: string; title?: string };
export type ExplainStep = Base & { type: 'explain'; term?: string; body: string };
export type ExampleStep = Base & { type: 'example'; body: string };
export type ChoiceStep = Base & { type: 'choice'; question: string; options: { key: string; text: string }[];
                                  answer: string; why?: string; reason?: boolean };
export type Accept = { number: number; tolerance?: number } | { text: string };
export type ShortStep = Base & { type: 'short'; question: string; accept: Accept[]; why?: string };
export type OpenStep = Base & { type: 'open'; kind: 'practice' | 'assessment'; gate?: boolean; task: string;
                                rubric: RubricStep[]; variants?: { id: string; scenario: string }[]; notes?: string };
export type Step = ExplainStep | ExampleStep | ChoiceStep | ShortStep | OpenStep;

// <lesson file without .md>.steps.yaml, next to the lesson
export function stepsFile(course: Course, item: Item): string {
  return path.join(course.dir, item.file.replace(/\.md$/, '') + '.steps.yaml');
}

// null = the lesson has no steps file (the AI-led chat is used instead)
export function loadSteps(course: Course, item: Item): Step[] | null {
  const file = stepsFile(course, item);
  if (!fs.existsSync(file)) return null;
  const raw = parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(raw?.steps) ? raw.steps as Step[] : [];
}

export const checkChoice = (step: ChoiceStep, answer: string): boolean => answer.trim() === step.answer;

// a number answer matches within its tolerance ("900", "900 requests"); a text answer matches case-insensitively, trimmed
export function checkShort(step: ShortStep, answer: string): boolean {
  const given = answer.trim();
  const num = given.replace(/,/g, '').match(/^(-?\d+(?:\.\d+)?)([^\d]*)$/);
  return step.accept.some((a) => 'number' in a
    ? num !== null && Math.abs(Number(num[1]) - a.number) <= (a.tolerance ?? 0)
    : given.toLowerCase() === a.text.trim().toLowerCase());
}

// the short label of a step: its title, else its question, else the first line of its task
export function stepLabel(step: Step): string {
  if (step.title) return step.title;
  if ('question' in step) return step.question;
  return 'task' in step ? step.task.trim().split('\n')[0] : '';
}
