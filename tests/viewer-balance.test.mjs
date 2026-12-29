import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../site/viewer.js', import.meta.url), 'utf8');
const read = vm.runInNewContext(source + '\nreadReport;', {
  document: { getElementById: () => ({ addEventListener() {} }) },
  location: { protocol: 'file:' },
});
const example = readFileSync(new URL('../site/examples/ledger.json', import.meta.url), 'utf8');

test('viewer rejects inconsistent flow and evidence counters', () => {
  assert.equal(read(example).transitions.length, 3);
  for (const field of ['retained', 'exited', 'lateEntries', 'reentered', 'unknownExits', 'unknownReentries']) {
    const report = JSON.parse(example);
    report.transitions[0][field] += 2;
    assert.throws(() => read(JSON.stringify(report)), /balance/, field);
  }
});
