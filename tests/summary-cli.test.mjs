import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { run } from '../src/cli.mjs';

function summary(...args) {
  const input = fileURLToPath(new URL('../examples/pipeline.json', import.meta.url));
  let output = '';
  const code = run(['summary', '--manifest', input, ...args],
    { write(value) { output += value; } }, { write() {} });
  return { code, output };
}

test('JSON summary balances each observed transition', () => {
  const { code, output } = summary();
  assert.equal(code, 0);
  const { stages, format } = JSON.parse(output);
  assert.equal(format, 'spatial-qc-ledger/summary-v1');
  assert.deepEqual(stages.map(s => s.uninterrupted), [6, 5, 4, 2]);
  for (const [i, s] of stages.slice(1).entries()) {
    assert.equal(s.rows, s.retained + s.reentered + s.lateEntries);
    assert.equal(stages[i].rows, s.retained + s.exited);
    assert.equal(s.documented + s.missing, s.exited + s.reentered);
  }
});

test('TSV matches the worked example and malformed options fail closed', () => {
  const fixture = readFileSync(new URL('../docs/summary.tsv', import.meta.url), 'utf8');
  assert.deepEqual(summary('--format', 'tsv'), { code: 0, output: fixture.replaceAll('\r\n', '\n') });
  assert.deepEqual(summary('--format', 'csv'), { code: 2, output: '' });
  assert.deepEqual(summary('--report', 'test'), { code: 2, output: '' });
});
