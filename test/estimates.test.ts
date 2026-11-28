import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/util.js is a classic browser script with top-level DOM code: evaluate only the sentence builder from it
const src = fs.readFileSync(new URL('../public/util.js', import.meta.url), 'utf8');
const fns = ['niceRound', 'estimateSentence'].map((n) => src.match(new RegExp(`^function ${n}[\\s\\S]*?^}`, 'm'))![0]).join('\n');
const ctx: any = {};
vm.runInNewContext(fns + ';this.niceRound = niceRound; this.estimateSentence = estimateSentence;', ctx);
const sentence = (credits: number, replies: number | null, graded: number | null = 0) => ctx.estimateSentence(credits, { tutorReplies: replies, gradedAnswers: graded }, 20) as string;

test('rounding is generous: small numbers as they are, then the nearest 5, 50, 500', () => {
  const r = (n: number) => ctx.niceRound(n) as number;
  assert.deepEqual([0.4, 1, 2.6, 9.4, 12, 37, 99, 180, 4080, 4300, 51234].map(r), [0, 1, 3, 9, 10, 35, 100, 200, 4000, 4500, 50000]);
});

test('one plain sentence with replies, lessons and graded answers', () => {
  assert.equal(sentence(2000, 4080, 205), 'With 2,000 credits you can have about 4,000 tutor replies — roughly 200 lessons with the tutor — or get about 200 open answers graded.');
});

test('singular and plural', () => {
  assert.equal(sentence(1, 1, 1), 'With 1 credit you can have about 1 tutor reply or get about 1 open answer graded.');
  assert.equal(sentence(60, 20, 1), 'With 60 credits you can have about 20 tutor replies — roughly 1 lesson with the tutor — or get about 1 open answer graded.');
});

test('parts that round to nothing are left out; zero and unknown give no sentence, a tiny amount "less than one reply"', () => {
  assert.equal(sentence(5, 3, 0), 'With 5 credits you can have about 3 tutor replies.');
  assert.equal(sentence(5, 3, 2), 'With 5 credits you can have about 3 tutor replies or get about 2 open answers graded.');
  assert.equal(sentence(1, 0.3, 0), '1 credit is less than one tutor reply.');
  assert.equal(sentence(0, 100), '');
  assert.equal(sentence(NaN, 100), '');
  assert.equal(sentence(100, null), '');
  assert.equal(sentence(100, 100, null), 'With 100 credits you can have about 100 tutor replies — roughly 5 lessons with the tutor.');
});

test('the sentence is one sentence', () => {
  assert.equal((sentence(7500, 15000, 800).match(/\./g) ?? []).length, 1);
});
