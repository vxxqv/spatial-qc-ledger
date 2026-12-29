# Stage and receipt formats

The manifest is JSON with `format` equal to `spatial-qc-ledger/manifest-v1`, an ordered `stages` array, and optional `allowUnexplainedReentry`. Each stage has an `id`, a local `.tsv` `roster` filename, and an optional `evidence` filename. Local filenames refer to files beside the manifest. The first stage has no incoming transition to annotate.

Give each property once per JSON object. If a property appears twice, `audit` and `verify` return `2` and report the repeated name and line. For example, a manifest can only set `allowUnexplainedReentry` once, and each stage can only name one `roster`.

Each roster is a plain tab-separated table. `sample_id` and `spot_id` may appear in any column order and are matched literally. Extra metadata columns are ignored by reconciliation and their original bytes remain represented in the file checksum. A header-only table represents zero observed spots. The row order is meaningful, and duplicates within the same stage are errors. The same spot label can appear in more than one sample.

For incoming evidence the exact required headers are `sample_id`, `spot_id`, `event`, and `reason`. `event` is `exit` or `reentry`. The evidence row must match a corresponding observed event between the previous stage and the stage to which the file belongs. A missing record leaves the exit reason unknown. Evidence line numbers count from the start of the corresponding evidence TSV.

## Receipt

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Report schema version `1`. |
| `stages` | Ordered observed roster sizes. |
| `transitions` | Retained, exited, reentered, and first-later-appearance counts for each adjacent pair. Unknown exits and reentries are counted separately. |
| `spots` | One history per literal composite key. Array order follows first appearance. Each history has the first stage, first exit if any, and ordered transition events. |
| `sourceManifestSha256`, `sourceFiles` | SHA-256 of the exact manifest and each roster and optional evidence source. |

A spot is retained when it appears in both consecutive rosters. A late entry has never appeared in any preceding roster. A reentry appears after at least one observed absence. `firstExit` remains unchanged across later reentries and exits. The counts satisfy `previous = retained + exited` and `next = retained + reentered + lateEntries` at every transition.

Input limits are 2–16 stages, 64 MiB of stage files combined, a 128 KiB manifest, and a 32 MiB receipt. The core also limits row count and key count. If a run exceeds the budgets, audit separate cohorts with identical keys and stage definitions. Check and redact identifiers before sharing a receipt publicly.

## Aggregate exports

The [numeric stage summary](stage-summary.md) has its own format. Only full ledger receipts can be replayed with `verify`. The viewer checks that transition counts balance with adjacent stages before displaying retention. A balanced total alone cannot establish the identities or reasons behind it.
