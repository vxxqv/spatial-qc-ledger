import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '../src/cli.mjs';

const digest = (url) => createHash('sha256').update(readFileSync(url)).digest('hex');
const fixturePath = (name) => new URL(`../${name}`, import.meta.url);

function collect(args) {
  let stdout = '';
  let stderr = '';
  const status = run(args, { write: (value) => { stdout += value; } }, { write: (value) => { stderr += value; } });
  return { status, stdout, stderr };
}

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spatial-qc-ledger-test-'));
  t.after(() => {
    for (const name of readdirSync(dir)) unlinkSync(join(dir, name));
    rmdirSync(dir);
  });
  return dir;
}

test('the shipped browser receipt reproduces the independent R exports byte for byte', () => {
  const manifest = fixturePath('examples/pipeline.json');
  const report = fixturePath('site/examples/ledger.json');
  const request = ['--manifest', fileURLToPath(manifest)];
  assert.equal(collect(['verify', ...request, '--report', fileURLToPath(report)]).status, 0);
  const actual = collect(['audit', ...request]);
  assert.equal(actual.status, 0, actual.stderr);
  assert.equal(actual.stdout, readFileSync(report, 'utf8'));
  const parsed = JSON.parse(actual.stdout);
  assert.equal(parsed.sourceManifestSha256, digest(manifest));
  assert.deepEqual(parsed.stages.map((stage) => stage.rows), [6, 5, 4, 2]);
  assert.deepEqual(parsed.transitions.map((item) => item.exited), [1, 1, 2]);
});

test('an unknown exit retains the receipt and triggers the optional workflow gate', (t) => {
  const dir = scratch(t);
  const current = join(dir, 'pipeline.json');
  const report = join(dir, 'report.json');
  writeFileSync(current, JSON.stringify({ format: 'spatial-qc-ledger/manifest-v1', stages: [
    { id: 'a', roster: 'a.tsv' }, { id: 'b', roster: 'b.tsv' },
  ] }));
  writeFileSync(join(dir, 'a.tsv'), 'sample_id\tspot_id\nX\t0001\n');
  writeFileSync(join(dir, 'b.tsv'), 'sample_id\tspot_id\n');
  const inputs = ['--manifest', current];
  const blocked = collect(['audit', ...inputs, '--output', report, '--fail-on-unknown']);
  assert.equal(blocked.status, 1, blocked.stderr);
  const saved = readFileSync(report, 'utf8');
  assert.equal(JSON.parse(saved).transitions[0].unknownExits, 1);
  assert.equal(collect(['audit', ...inputs, '--output', report]).status, 2);
  assert.equal(readFileSync(report, 'utf8'), saved);
  assert.equal(collect(['verify', ...inputs, '--report', report]).status, 0);
  writeFileSync(join(dir, 'a.tsv'), 'sample_id\tspot_id\nX\t0002\n');
  assert.match(collect(['verify', ...inputs, '--report', report]).stderr, /differs from the ledger/u);
});

test('rejects unexpected manifest fields, path traversal, and broken source encodings', (t) => {
  const dir = scratch(t);
  const manifest = join(dir, 'pipeline.json');
  const testData = { format: 'spatial-qc-ledger/manifest-v1', stages: [
    { id: 'a', roster: 'a.tsv' }, { id: 'b', roster: 'b.tsv' },
  ] };
  writeFileSync(join(dir, 'a.tsv'), 'sample_id\tspot_id\nX\t1\n');
  writeFileSync(join(dir, 'b.tsv'), Buffer.from([0xff]));
  const args = ['audit', '--manifest', manifest];
  writeFileSync(manifest, JSON.stringify(testData));
  assert.match(collect(args).stderr, /b\.tsv is not valid UTF-8/u);
  writeFileSync(manifest, JSON.stringify({ ...testData, fake: true }));
  assert.match(collect(args).stderr, /manifest with 2–16 stages/u);
  testData.stages[1].roster = '../b.tsv';
  writeFileSync(manifest, JSON.stringify(testData));
  const bad = collect(args);
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /local .*\.tsv filenames/u);
});
