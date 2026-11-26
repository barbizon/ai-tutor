import type { RubricSplit } from './courses.ts';

export type RubricItem = { name: string; max: number };
export type Deduction = { reason: string; points: number };
export type GradedItem = { name: string; max: number; earned: number; deductions: Deduction[] };
export type Result = { items: GradedItem[]; total: number; critical: boolean };

export function validateRubric(items: RubricItem[], split?: RubricSplit): string | null {
  const names = new Set(items.map((i) => i.name));
  if (names.size !== items.length) return 'rubric item names must be unique';
  if (items.some((i) => !(i.max > 0))) return 'every rubric item needs max > 0';
  const sum = items.reduce((a, i) => a + i.max, 0);
  if (sum !== 100) return `rubric must sum to 100, got ${sum}`;
  if (split) {
    const keys = Object.keys(split);
    const same = keys.length === items.length && items.every((i) => split[i.name] === i.max);
    if (!same) return `rubric must use the fixed split: ${keys.map((k) => `${k} ${split[k]}`).join(', ')}`;
  }
  return null;
}

export function computeResult(rubric: RubricItem[],
                              graded: { name: string; deductions: Deduction[] }[],
                              critical: boolean): Result | string {
  const names = graded.map((g) => g.name).sort().join('|');
  if (names !== rubric.map((r) => r.name).sort().join('|')) return 'graded items must match the rubric items exactly';
  const items: GradedItem[] = [];
  for (const r of rubric) {
    const g = graded.find((x) => x.name === r.name)!;
    if (g.deductions.some((d) => !(d.points > 0))) return `deduction points must be > 0 (item ${r.name})`;
    const earned = r.max - g.deductions.reduce((a, d) => a + d.points, 0);
    if (earned < 0) return `deductions exceed the maximum for item ${r.name}`;
    items.push({ name: r.name, max: r.max, earned, deductions: g.deductions });
  }
  return { items, total: items.reduce((a, i) => a + i.earned, 0), critical };
}

export function isPass(r: Result, passMark: number): boolean {
  return r.total >= passMark && !r.critical;
}
