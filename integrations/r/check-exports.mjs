import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [folder] = process.argv.slice(2);
if (!folder) throw new Error('provide the directory written by export-pilot.R');
const generated = readdirSync(folder).filter((name) => name.endsWith('.tsv')).sort();
const examples = new URL('../../examples/', import.meta.url);
const expected = readdirSync(examples).filter((name) => name.endsWith('.tsv')).sort();
assert.deepEqual(generated, expected);
for (const file of generated) {
  const fromR = readFileSync(resolve(folder, file), 'utf8').replaceAll('\r\n', '\n');
  const supplied = readFileSync(new URL(file, examples), 'utf8');
  assert.equal(fromR, supplied, `${file} differs from the independent R export`);
}
console.log(`Verified all ${generated.length} roster and evidence exports against base R.`);
