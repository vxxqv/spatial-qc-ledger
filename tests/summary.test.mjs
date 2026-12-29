import assert from 'node:assert/strict';
import test from 'node:test';
import { summarize } from '../src/ledger.mjs';
import { summaryTsv } from '../src/summary-tsv.mjs';

function stage(id, spots) {
  return { id, tsv: 'sample_id\tspot_id\n' + [...spots].map(k => 'private\t' + k + '\n').join('') };
}

test('separate original membership from uninterrupted retention after a return', () => {
  const stages = [stage('input', 'ab'), stage('drop', 'bc'), stage('return', 'ac'), stage('final', 'b')];
  const { stages: rows } = summarize(stages, { allowUnexplainedReentry: true });
  assert.deepEqual(rows.map(r => r.original), [2, 1, 1, 1]);
  assert.deepEqual(rows.map(r => r.uninterrupted), [2, 1, 0, 0]);
  assert.deepEqual(rows.map(r => r.missing), [null, 1, 2, 3]);
  assert.deepEqual(rows.map(r => r.netChange), [null, 0, 0, -1]);
  assert.throws(() => summarize(stages), /reenters/);
});

test('summary excludes free text, stage labels and identifiers in both formats', () => {
  const step = stage('privateLabel', 'b');
  step.evidenceTsv = 'sample_id\tspot_id\tevent\treason\nprivate\ta\texit\tprivateReason\n';
  const data = summarize([stage('secret', 'ab'), step]);
  assert.equal(data.stages[1].documented, 1);
  assert.equal(data.stages[1].missing, 0);
  assert.doesNotMatch(JSON.stringify(data) + summaryTsv(data), /private|secret/);
  const [header, first, last] = summaryTsv(data).trimEnd().split('\n');
  assert.equal(first.split('\t').length, header.split('\t').length);
  assert.equal(first.split('\t')[3], '');
  assert.equal(last.split('\t')[3], '-1');
});
