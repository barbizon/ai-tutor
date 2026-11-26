import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/util.js is a classic browser script with top-level DOM code: evaluate only splitChoices from it
const src = fs.readFileSync(new URL('../public/util.js', import.meta.url), 'utf8');
const fn = src.match(/^function splitChoices[\s\S]*?^}/m)![0];
const ctx: any = {};
vm.runInNewContext(fn + ';this.splitChoices = splitChoices;', ctx);
const splitChoices = (s: string) => JSON.parse(JSON.stringify(ctx.splitChoices(s)));

test('full marker is parsed and stripped', () => {
  const r = splitChoices('Next is load.\n\n[[choices: Continue | Show me an example first | I have a question]]');
  assert.equal(r.text, 'Next is load.');
  assert.deepEqual(r.choices, ['Continue', 'Show me an example first', 'I have a question']);
});

test('no marker leaves the text alone', () => {
  assert.deepEqual(splitChoices('Just text.'), { text: 'Just text.', choices: [] });
});

test('partial marker while streaming is hidden, no choices yet', () => {
  for (const tail of ['[', '[[', '[[cho', '[[choices: Continue | Sho']) {
    assert.deepEqual(splitChoices(`Hello\n\n${tail}`), { text: 'Hello', choices: [] });
  }
});

test('extra spaces, empty options and more than four options', () => {
  const r = splitChoices('Hi\n[[  Choices :  A  |  | B|C | D | E ]]  ');
  assert.equal(r.text, 'Hi');
  assert.deepEqual(r.choices, ['A', 'B', 'C', 'D']);
});
