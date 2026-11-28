import { loadCourse } from './courses.ts';
import type { Course, Item } from './courses.ts';
import {
  CAUSES, getProgress, knownTerms, listThreads, readAttempts, readActivity, readCorrections, readMessages, readParked, runsOf,
} from './enrollment.ts';
import { KINDS, emptyKinds, readPeriods } from './study-time.ts';
import type { Kinds } from './study-time.ts';
import type { Activity, AttemptRecord, Cause, Correction, Progress } from './enrollment.ts';
import { effectiveScores } from './tools.ts';
import { isKnownExplain } from './player.ts';
import { loadSteps, stepLabel } from './steps.ts';
import { commentsOf, ratingOf } from './feedback.ts';
import type { Step } from './steps.ts';
import { creditsByCourse } from './spend.ts';
import { estimateOf } from './estimates.ts';

type Counts = Record<Cause, number>;
const zero = (): Counts => Object.fromEntries(CAUSES.map((c) => [c, 0])) as Counts;

// ---------- the numbers behind a step's score and the suggestion rules ----------

// score weights: one point list, so a change is made in one place
export const WEIGHTS = {
  firstTryWrong: 3, explainDifferently: 2, ask: 2, lowRubricItem: 3,
  cause: { 'unclear-material': 3, 'missing-prerequisite': 3, misconception: 2, slip: 0, 'tutor-error': 2, 'generated-variant': 1 } as Record<Cause, number>,
};
const LOW_RUBRIC = 60;           // a rubric item whose average is under this % counts as hot
const AWAY_MS = 30 * 60 * 1000;  // a longer gap between two events means the learner was away

export type Suggestion = { rule: string; text: string; evidence: string[] };
type WrongAnswer = { answer: string; text?: string; count: number };
type RubricStat = { name: string; avgPct: number; graded: number };
type CorrectionOut = { concept: string; learnerSaid: string; correction: string; cause: Cause; at: string };

export type StepInsight = {
  stepId: string; number: number; type: Step['type']; title: string; score: number;
  attempts: number; firstTryWrong: number; wrongAnswers: WrongAnswer[];
  explainThreads: number; askThreads: number; reasonThreads: number; questions: string[];
  open: null | { graded: number; items: RubricStat[]; deductions: { reason: string; count: number }[]; retries: number; variantsUsed: number; aiVariants: number };
  corrections: CorrectionOut[]; knownSkips: number; avgSeconds: number | null;
  evidence: string[]; suggestions: Suggestion[];
};
export type LessonInsight = {
  itemId: string; title: string; kind: Item['kind']; score: number; comments: number; stepCount: number; quietSteps: number;
  steps: StepInsight[]; corrections: CorrectionOut[]; parked: string[]; suggestions: Suggestion[];
};

const norm = (s: string) => s.trim().toLowerCase();
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const quote = (s: string) => `“${clip(s.replace(/\s+/g, ' '), 140)}”`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
export function fmtDuration(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 1) return `${Math.round(sec)}s`;
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

// ---------- suggestion rules: one list, each rule reads one step's numbers and says what to change ----------

const correctionRules = (list: CorrectionOut[], where: string): Suggestion[] => {
  const out: Suggestion[] = [];
  const byConcept = (cause: Cause) => {
    const m = new Map<string, CorrectionOut[]>();
    for (const c of list.filter((x) => x.cause === cause)) m.set(norm(c.concept), [...(m.get(norm(c.concept)) ?? []), c]);
    return [...m.values()];
  };
  const evidenceOf = (l: CorrectionOut[]) => [`${plural(l.length, 'correction')} on this concept`, ...l.slice(-2).map((c) => `${quote(c.learnerSaid)} → ${c.correction}`)];
  for (const l of byConcept('missing-prerequisite')) out.push({ rule: 'missing-prerequisite', text: `Teach “${l[0].concept}” earlier: learners needed it ${where} and had not met it.`, evidence: evidenceOf(l) });
  for (const l of byConcept('tutor-error')) out.push({ rule: 'tutor-error', text: `Fix the tutor notes and grading guidance on “${l[0].concept}”: the tutor was wrong or graded unfairly.`, evidence: evidenceOf(l) });
  for (const l of byConcept('unclear-material')) out.push({ rule: 'unclear-material', text: `The material on “${l[0].concept}” was unclear: add an example or simplify the wording.`, evidence: evidenceOf(l) });
  return out;
};

type Rule = (s: StepInsight, titleOf: (id: string) => string) => Suggestion[];
const STEP_RULES: Rule[] = [
  // one wrong option chosen by most of the wrong answers
  (s) => {
    const total = s.wrongAnswers.reduce((n, w) => n + w.count, 0);
    const top = s.wrongAnswers[0];
    if ((s.type !== 'choice' && s.type !== 'short') || total < 2 || !top || top.count * 2 <= total) return [];
    const text = s.type === 'choice'
      ? `Option ${top.answer} is a tempting distractor: make sure the “why” explains it, or that the explain step before covers it.`
      : `Most wrong answers are “${top.answer}”: name this mistake in the “why”, or in the explain step before.`;
    return [{ rule: 'distractor', text,
      evidence: [`${top.count} of ${total} wrong answers were ${top.answer}${top.text ? ` (${quote(top.text)})` : ''}`] }];
  },
  (s) => s.explainThreads < 1 ? [] : [{ rule: 'explain', text: 'The explanation did not land: add an example or simplify it.',
    evidence: [`“Explain differently” was used ${s.explainThreads}×`] }],
  (s) => (s.open?.items ?? []).filter((i) => i.avgPct < LOW_RUBRIC).map((i) => ({
    rule: 'rubric', text: `Learners lose most points on “${i.name}”: add a worked example or a sample answer before this task, or clarify the task.`,
    evidence: [`“${i.name}” averages ${i.avgPct}% over ${plural(i.graded, 'graded attempt')}`] })),
  (s) => correctionRules(s.corrections, 'at this step'),
];

// ---------- aggregation ----------

type Acc = {
  firstTry: { right: number; wrong: number };
  wrong: Map<string, WrongAnswer>; attempts: number;
  explain: number; ask: number; reason: number; questions: { text: string; at: string }[];
  rubric: Map<string, { earned: number; max: number; n: number }>; deductions: Map<string, { reason: string; count: number }>;
  graded: number; retries: number; variantsUsed: number; aiVariants: number;
  corrections: Correction[]; knownSkips: number; seconds: number[];
};
const newAcc = (): Acc => ({
  firstTry: { right: 0, wrong: 0 }, wrong: new Map(), attempts: 0,
  explain: 0, ask: 0, reason: 0, questions: [], rubric: new Map(), deductions: new Map(),
  graded: 0, retries: 0, variantsUsed: 0, aiVariants: 0, corrections: [], knownSkips: 0, seconds: [],
});

type Summary = { gradeTotals: number[]; firstRight: number; firstTotal: number; activeMs: number; onScreenRuns: number; timeKinds: Kinds; tokens: { input: number; cached: number; output: number } };

// every event time of a run, to add up the time spent in front of the course
function activeMs(eid: string, attempts: AttemptRecord[]): number {
  const times = [...attempts.map((a) => a.at), ...readMessages(eid).map((m) => m.at)].map((t) => Date.parse(t)).sort((a, b) => a - b);
  let sum = 0;
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] <= AWAY_MS) sum += times[i] - times[i - 1];
  return sum;
}

type Rubric = Extract<AttemptRecord, { type: 'rubric' }>;

// folds one run's lesson into the accumulators
function foldRun(p: Progress, activity: Activity | null, course: Course, item: Item, steps: Step[], accs: Map<string, Acc>, attempts: AttemptRecord[], known: string[], summary: Summary): boolean {
  const eid = p.id;
  const threads = listThreads(eid).filter((t) => t.itemId === item.id);
  const messages = readMessages(eid);
  const records = attempts.filter((a): a is Extract<AttemptRecord, { type: 'step' }> => a.type === 'step' && a.itemId === item.id);
  const rubrics = attempts.filter((a): a is Rubric => a.type === 'rubric' && a.gateId === item.id);
  const touched = records.length || threads.length || rubrics.length;
  const scored = effectiveScores(attempts);
  const marks: { done: number | null; talk: number }[] = [];
  const answers = new Map<string, { answer: string; correct: boolean }>();

  for (const step of steps) {
    const a = accs.get(step.id)!;
    const mine = records.filter((r) => r.stepId === step.id);
    let done: number | null = mine.length ? Date.parse(mine.at(-1)!.at) : null;
    if (mine.length) {
      a.attempts += mine.length;
      const first = mine[0];
      answers.set(step.id, { answer: first.answer, correct: first.correct });
      summary.firstTotal++;
      if (first.correct) { a.firstTry.right++; summary.firstRight++; } else {
        a.firstTry.wrong++;
        const key = norm(first.answer);
        const w = a.wrong.get(key) ?? { answer: first.answer.trim(), count: 0 };
        if (step.type === 'choice') w.text = step.options.find((o) => o.key === first.answer.trim())?.text;
        w.count++;
        a.wrong.set(key, w);
      }
    }
    const mt = threads.filter((t) => t.stepId === step.id);
    let talk = 0;
    for (const t of mt) {
      const msgs = messages.filter((m) => m.threadId === t.id);
      if (t.mode !== 'grade' && t.mode !== 'variant') talk = Math.max(talk, ...msgs.map((m) => Date.parse(m.at)));
      if (t.mode === 'explain') a.explain++;
      if (t.mode === 'reason') a.reason++;
      if (t.mode === 'variant') a.aiVariants++;
      if (t.mode === 'ask') {
        a.ask++;
        const q = msgs.find((m) => m.role === 'learner');
        if (q) a.questions.push({ text: q.text, at: q.at });
      }
    }
    if (step.type === 'open') {
      const mine = rubrics.filter((r) => r.stepId === step.id);
      const ids = new Set(mine.map((r) => r.assessmentId));
      const grades = scored.filter((s) => ids.has(s.assessmentId));
      a.graded += grades.length;
      a.retries += Math.max(0, grades.length - 1);
      if (step.variants?.length) a.variantsUsed += mine.filter((r) => step.variants!.some((v) => v.scenario === r.scenario)).length;
      for (const g of grades) {
        for (const i of g.result.items) {
          const r = a.rubric.get(i.name) ?? { earned: 0, max: 0, n: 0 };
          r.earned += i.earned; r.max += i.max; r.n++;
          a.rubric.set(i.name, r);
          for (const d of i.deductions) {
            const key = norm(d.reason);
            const e = a.deductions.get(key) ?? { reason: d.reason.trim(), count: 0 };
            e.count++;
            a.deductions.set(key, e);
          }
        }
      }
      const graded = attempts.filter((x) => (x.type === 'grade' || x.type === 'correction') && ids.has(x.assessmentId));
      if (graded.length) done = Date.parse(graded.at(-1)!.at);
    }
    if (isKnownExplain(step, known) && touched) a.knownSkips++;
    marks.push({ done, talk });
  }

  // time on a step: the seconds counted on screen, else (old runs) from the latest mark of the earlier steps to this step's completion
  steps.forEach((step, i) => {
    if (activity) {
      const sec = activity.items[item.id]?.steps[step.id];
      if (sec) accs.get(step.id)!.seconds.push(sec);
      return;
    }
    const done = marks[i].done;
    const before = Math.max(0, ...marks.slice(0, i).flatMap((m) => [m.done ?? 0, m.talk]));
    if (done === null || !before || done <= before || done - before > AWAY_MS) return;
    accs.get(step.id)!.seconds.push((done - before) / 1000);
  });

  // wrong here, then right with the same answer on the next answered step
  return !!touched;
}

const correctionOut = (c: Correction): CorrectionOut => ({ concept: c.concept, learnerSaid: c.learnerSaid, correction: c.correction, cause: c.cause, at: c.at });
const causeScore = (list: { cause: Cause }[]) => list.reduce((n, c) => n + WEIGHTS.cause[c.cause], 0);

function evidenceLines(s: StepInsight): string[] {
  const out: string[] = [];
  if (s.firstTryWrong) {
    out.push(`${s.firstTryWrong} of ${plural(s.attempts, 'attempt')} wrong on the first try`);
    out.push(`Wrong answers: ${s.wrongAnswers.map((w) => `${w.answer}${w.text ? ` ${quote(w.text)}` : ''} ×${w.count}`).join(', ')}`);
  }
  if (s.explainThreads) out.push(`“Explain differently” used ${s.explainThreads}×`);
  if (s.askThreads) out.push(`${plural(s.askThreads, 'question')} asked: ${s.questions.map(quote).join(' · ')}`);
  if (s.reasonThreads) out.push(`${plural(s.reasonThreads, 'learner')} explained their reasoning`);
  const o = s.open;
  if (o) {
    const low = o.items.filter((i) => i.avgPct < LOW_RUBRIC);
    if (low.length) out.push(`Weak rubric items: ${low.map((i) => `${i.name} ${i.avgPct}%`).join(', ')}`);
    for (const d of o.deductions.slice(0, 3)) out.push(`${d.count}× lost points: ${quote(d.reason)}`);
    if (o.retries) out.push(`${plural(o.retries, 'retry')}${o.aiVariants ? `, ${plural(o.aiVariants, 'AI-written scenario')}` : ''}`);
  }
  for (const c of s.corrections.slice(-2)) out.push(`Corrected (${c.cause}): ${quote(c.learnerSaid)} → ${c.correction}`);
  if (s.knownSkips) out.push(`${plural(s.knownSkips, 'learner')} already knew the term and skipped it`);
  if (s.avgSeconds !== null) out.push(`About ${fmtDuration(s.avgSeconds)} on this step`);
  return out;
}

// credits the course has used, the averages, and the estimate next to the actual average per finished course
function creditsJson(courseId: string) {
  const sp = creditsByCourse(courseId);
  const est = estimateOf(courseId);
  return { total: sp.total, build: sp.build, perLearner: sp.averages.perLearner, perLesson: sp.averages.perLesson,
    perFinishedRun: sp.averages.perFinishedRun, finishedRuns: sp.averages.finishedRuns,
    estimate: est ? { credits: est.credits, basis: est.basis } : null };
}

export function courseInsights(courseId: string) {
  const course = loadCourse(courseId);
  const known = new Set(course.items.map((i) => i.id));
  const runs = runsOf(courseId);
  const summary: Summary = { gradeTotals: [], firstRight: 0, firstTotal: 0, activeMs: 0, onScreenRuns: 0, timeKinds: emptyKinds(), tokens: { input: 0, cached: 0, output: 0 } };

  const itemSteps = new Map(course.items.map((i) => [i.id, loadSteps(course, i) ?? []]));
  const accs = new Map<string, Map<string, Acc>>(course.items.map((i) => [i.id, new Map(itemSteps.get(i.id)!.map((s) => [s.id, newAcc()]))]));
  const lessonCorrections = new Map<string, Correction[]>();
  const parked = new Map<string, string[]>();
  const entries: (Correction & { run: string })[] = [];
  const comments = commentsOf(courseId).filter((c) => known.has(c.itemId));

  for (const p of runs) {
    const attempts = readAttempts(p.id);
    const knownWords = knownTerms(p.id);
    const activity = readActivity(p.id);
    if (activity) { summary.activeMs += activity.total * 1000; summary.onScreenRuns++; } else summary.activeMs += activeMs(p.id, attempts);
    for (const period of readPeriods(p.id)) for (const k of KINDS) summary.timeKinds[k] += period.kinds[k];
    summary.tokens.input += p.tokens.input; summary.tokens.cached += p.tokens.cached ?? 0; summary.tokens.output += p.tokens.output;
    for (const s of effectiveScores(attempts)) summary.gradeTotals.push(s.result.total);
    for (const item of course.items) {
      const steps = itemSteps.get(item.id)!;
      if (steps.length) foldRun(p, activity, course, item, steps, accs.get(item.id)!, attempts, knownWords, summary);
    }
    const run = `Take ${runs.indexOf(p) + 1}`;
    for (const c of readCorrections(p.id)) {
      if (!known.has(c.itemId)) continue;
      entries.push({ ...c, run });
      const a = c.stepId ? accs.get(c.itemId)?.get(c.stepId) : undefined;
      if (a) a.corrections.push(c);
      else lessonCorrections.set(c.itemId, [...(lessonCorrections.get(c.itemId) ?? []), c]);
    }
    for (const q of readParked(p.id)) if (known.has(q.itemId)) parked.set(q.itemId, [...(parked.get(q.itemId) ?? []), q.text]);
  }
  entries.sort((a, b) => a.at.localeCompare(b.at));

  const lessons: LessonInsight[] = [];
  for (const item of course.items) {
    const steps = itemSteps.get(item.id)!;
    const stepTitle = new Map(steps.map((s, i) => [s.id, `step ${i + 1}`]));
    const all = steps.map((step, i): StepInsight => {
      const a = accs.get(item.id)!.get(step.id)!;
      const items = [...a.rubric.entries()].map(([name, r]): RubricStat => ({ name, avgPct: r.max ? Math.round((r.earned / r.max) * 100) : 0, graded: r.n }));
      const open = step.type === 'open' ? {
        graded: a.graded, items, retries: a.retries, variantsUsed: a.variantsUsed, aiVariants: a.aiVariants,
        deductions: [...a.deductions.values()].sort((x, y) => y.count - x.count),
      } : null;
      const corrections = a.corrections.map(correctionOut);
      const s: StepInsight = {
        stepId: step.id, number: i + 1, type: step.type, title: clip(stepLabel(step).replace(/^[-*\s]+/, '').replace(/\*\*|`/g, '').replace(/\s+/g, ' '), 100), score: 0,
        attempts: a.attempts, firstTryWrong: a.firstTry.wrong,
        wrongAnswers: [...a.wrong.values()].sort((x, y) => y.count - x.count),
        explainThreads: a.explain, askThreads: a.ask, reasonThreads: a.reason,
        questions: a.questions.sort((x, y) => y.at.localeCompare(x.at)).slice(0, 5).map((q) => q.text),
        open, corrections, knownSkips: a.knownSkips,
        avgSeconds: a.seconds.length ? a.seconds.reduce((n, x) => n + x, 0) / a.seconds.length : null,
        evidence: [], suggestions: [],
      };
      s.score = s.firstTryWrong * WEIGHTS.firstTryWrong + s.explainThreads * WEIGHTS.explainDifferently + s.askThreads * WEIGHTS.ask
        + items.filter((r) => r.avgPct < LOW_RUBRIC).length * WEIGHTS.lowRubricItem + causeScore(corrections);
      s.suggestions = STEP_RULES.flatMap((rule) => rule(s, (id) => stepTitle.get(id) ?? id));
      s.evidence = evidenceLines(s);
      return s;
    });
    const mine = (lessonCorrections.get(item.id) ?? []).map(correctionOut);
    const questions = parked.get(item.id) ?? [];
    const hot = all.filter((s) => s.score > 0).sort((x, y) => y.score - x.score || x.number - y.number);
    const suggestions = [...correctionRules(mine, 'in this lesson'),
      ...(questions.length ? [{ rule: 'parked', text: 'Learners keep asking things the lesson does not cover: consider these topics.',
        evidence: [...new Set(questions)].slice(-5).map(quote) }] : [])];
    const score = hot.reduce((n, s) => n + s.score, 0) + causeScore(mine);
    const commentCount = comments.filter((c) => c.itemId === item.id).length;
    if (!score && !questions.length && !commentCount) continue;
    lessons.push({ itemId: item.id, title: item.title, kind: item.kind, score, comments: commentCount, stepCount: steps.length, quietSteps: all.length - hot.length,
      steps: hot, corrections: mine, parked: [...new Set(questions)].slice(-5), suggestions });
  }
  lessons.sort((a, b) => b.score - a.score);

  const totals = zero();
  for (const e of entries) totals[e.cause]++;
  const items = [];
  for (const item of course.items) {
    const mine = entries.filter((e) => e.itemId === item.id);
    if (!mine.length) continue;
    const causes = zero();
    const byConcept = new Map<string, typeof mine>();
    for (const e of mine) {
      causes[e.cause]++;
      byConcept.set(norm(e.concept), [...(byConcept.get(norm(e.concept)) ?? []), e]);
    }
    const concepts = [...byConcept.values()].map((list) => {
      const c = zero();
      for (const e of list) c[e.cause]++;
      return {
        concept: list[0].concept.trim(), count: list.length, causes: c,
        examples: list.slice(-3).reverse().map((e) => ({ learnerSaid: e.learnerSaid, correction: e.correction, run: e.run, at: e.at })),
      };
    }).sort((a, b) => b.count - a.count);
    items.push({ itemId: item.id, title: item.title, count: mine.length, causes, concepts });
  }
  const titleOf = new Map(course.items.map((i) => [i.id, i.title]));
  const recent = entries.slice(-50).reverse().map((e) => ({
    itemId: e.itemId, itemTitle: titleOf.get(e.itemId), concept: e.concept, learnerSaid: e.learnerSaid,
    correction: e.correction, cause: e.cause, run: e.run, at: e.at,
  }));

  const stepNo = (itemId: string, stepId: string | null) => stepId ? (itemSteps.get(itemId)!.findIndex((s) => s.id === stepId) + 1) || null : null;
  const commentsOut = comments.map((c) => ({ id: c.id, itemId: c.itemId, itemTitle: titleOf.get(c.itemId), stepNumber: stepNo(c.itemId, c.stepId), userName: c.userName, text: c.text, at: c.createdAt }));
  const { avg, count } = ratingOf(courseId, '');
  const g = summary.gradeTotals;
  return {
    courseId, title: course.title,
    summary: {
      runs: runs.length, firstTryAccuracy: summary.firstTotal ? Math.round((summary.firstRight / summary.firstTotal) * 100) : null,
      avgGrade: g.length ? Math.round(g.reduce((n, x) => n + x, 0) / g.length) : null,
      activeSeconds: Math.round(summary.activeMs / 1000), onScreen: runs.length > 0 && summary.onScreenRuns === runs.length, timeKinds: summary.timeKinds, tokens: summary.tokens, rating: { avg, count },
    },
    credits: creditsJson(courseId),
    lessons,
    corrections: { totals, items, recent },
    comments: commentsOut,
  };
}

// the lesson's hot spots and suggestions as text for the builder's revise prompt
export function lessonInsightsText(lesson: LessonInsight): string {
  const bullets = (l: string[], pad = '  ') => l.map((x) => `${pad}- ${x}`).join('\n');
  const steps = lesson.steps.map((s) => [
    `### Step ${s.number} (id ${s.stepId}, ${s.type}, score ${s.score}): ${s.title}`,
    s.evidence.length ? `Evidence:\n${bullets(s.evidence, '')}` : '',
    s.suggestions.length ? `Suggestions:\n${s.suggestions.map((x) => `- ${x.text}\n${bullets(x.evidence)}`).join('\n')}` : '',
  ].filter(Boolean).join('\n'));
  const lessonWide = [...lesson.suggestions.map((x) => `- ${x.text}\n${bullets(x.evidence)}`)];
  return [`## Learner evidence for lesson ${lesson.itemId} (${lesson.title}), score ${lesson.score}`, ...steps,
    lessonWide.length ? `### Whole lesson\n${lessonWide.join('\n')}` : ''].filter(Boolean).join('\n\n');
}

export function lessonInsights(courseId: string, itemId: string): LessonInsight | null {
  return courseInsights(courseId).lessons.find((l) => l.itemId === itemId) ?? null;
}
