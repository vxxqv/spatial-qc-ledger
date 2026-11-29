import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const [path] = process.argv.slice(2);
if (!path) throw new Error('provide the ledger.json written for this example');
const { stages, transitions, spots } = JSON.parse(readFileSync(path, 'utf8'));

assert.deepEqual(stages, [{ id: 'before', rows: 4 }, { id: 'after', rows: 2 }]);
assert.deepEqual(transitions, [{
  from: 'before', to: 'after', retained: 2, exited: 2, reentered: 0, lateEntries: 0,
  unknownExits: 1, unknownReentries: 0,
}]);
assert.deepEqual(spots.map(({ sampleId, spotId, firstExit }) => [sampleId, spotId, firstExit]), [
  ['01', '001', null],
  ['01', '002', { kind: 'exit', from: 'before', to: 'after', reason: 'Excluded by the synthetic review list', evidenceRow: 2 }],
  ['02', '001', null],
  ['02', '003', { kind: 'exit', from: 'before', to: 'after', reason: null, evidenceRow: null }],
]);
console.log('Verified the two retained IDs, documented exit, and undocumented exit.');
