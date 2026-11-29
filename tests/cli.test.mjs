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

test('the CLI reports the package version', () => {
  const { version } = JSON.parse(readFileSync(fixturePath('package.json'), 'utf8'));
  assert.deepEqual(collect(['--version']), { status: 0, stdout: `spatial-qc-ledger ${version}\n`, stderr: '' });
});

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

test('audit and verify reject repeated manifest properties before reading stage files', (t) => {
  const dir = scratch(t);
  const manifest = join(dir, 'pipeline.json');
  const report = join(dir, 'ledger.json');
  const args = ['--manifest', manifest];
  const cases = [
    [String.raw`"allowUnexplainedReentry": false, "allowUnexplainedReentr\u0079": true,`,
      '{"id":"raw","roster":"absent.tsv"}', 'allowUnexplainedReentry'],
    ['', '{"id":"raw","roster":"absent.tsv","roster":"other.tsv"}', 'roster'],
  ];
  for (const [policy, firstStage, name] of cases) {
    writeFileSync(manifest, `{"format":"spatial-qc-ledger/manifest-v1",${policy}
      "stages":[${firstStage},{"id":"reviewed","roster":"other.tsv"}]}`);
    const audit = collect(['audit', ...args, '--output', report]);
    const replay = collect(['verify', ...args, '--report', report]);
    for (const result of [audit, replay]) {
      assert.equal(result.status, 2);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, new RegExp(`duplicate manifest property "${name}"`, 'u'));
    }
    assert.deepEqual(readdirSync(dir), ['pipeline.json']);
  }
});

test('manifest property checks ignore quoted braces and repeated names in separate stages', (t) => {
  const dir = scratch(t);
  const manifest = join(dir, 'pipeline.json');
  const roster = 'sample_id\tspot_id\nS\t01\n';
  writeFileSync(join(dir, 'a.tsv'), roster);
  writeFileSync(join(dir, 'b.tsv'), roster);
  writeFileSync(manifest, String.raw`{"format":"spatial-qc-ledger/manifest-v1","stages":[
    {"i\u0064":"raw\"roster\":{old}","roster":"a.tsv"},
    {"id":"checked\\results","roster":"b.tsv"}]}`);
  const result = collect(['audit', '--manifest', manifest]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).stages.map(({ id }) => id), ['raw"roster":{old}', 'checked\\results']);
});
