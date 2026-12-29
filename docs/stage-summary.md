# Read a stage summary

```sh
spatial-qc-ledger summary --manifest examples/pipeline.json
spatial-qc-ledger summary --manifest examples/pipeline.json --format tsv --output stages.tsv
```

Both forms rebuild a ledger from local exports. The JSON format is `spatial-qc-ledger/summary-v1`. The [tab-separated example](summary.tsv) uses the same stage fields, one row per stage. Output files must be new. Use `--fail-on-unknown` for exit 1 after writing results with missing evidence. Invalid input returns 2.

| Field | Meaning |
| --- | --- |
| stage | One-based position in the manifest |
| rows | Pairs at this stage |
| original | Pairs present both now and at stage 1, including those that came back |
| uninterrupted | Stage 1 pairs present at every stage so far |
| retained | Pairs shared with the preceding stage |
| exited | Pairs lost since the preceding stage |
| reentered | Previously seen pairs returning after an absence |
| lateEntries | Pairs observed for the first time after stage 1 |
| netChange | Current rows minus preceding rows |
| documented, missing | Exits and reentries with and without supplied reasons |

Stage 1 has no incoming transition. Transition fields are null in JSON and blank in TSV. Late entries are outside the evidence counts.

## Why distinguish these numbers?

Start with A and B. Keep B and add C. Then keep C and bring A back while B leaves. Every stage has two pairs. At the end, one of the original two is present and none has remained continuously. A flat total can hide complete turnover.

## JavaScript

```js
import { summarize } from 'spatial-qc-ledger';
const stages = [
  { id: 'start', tsv: 'sample_id\tspot_id\ns\ta\ns\tb\n' },
  { id: 'end', tsv: 'sample_id\tspot_id\ns\tb\n' },
];
const report = summarize(stages);
console.log(report.stages[1].missing); // 1
```

The summary omits stage labels, sample and spot identifiers, source hashes and free-text reasons. Counts may still reveal small groups. Error messages can include input identifiers. Keep the full receipt and exports for local verification. The viewer and `verify` expect a full receipt.
