# Spatial QC Ledger

[![CI](https://github.com/vxxqv/spatial-qc-ledger/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vxxqv/spatial-qc-ledger/actions/workflows/ci.yml) [![Zenodo archive](https://zenodo.org/badge/DOI/10.5281/zenodo.24660463.svg)](https://doi.org/10.5281/zenodo.24660463)

Find the stage where each spatial spot first stopped appearing. Spatial QC Ledger compares your exported spot rosters in a declared order and separates observed membership changes from the reasons your pipeline recorded.

[Documentation and interactive example](https://vxxqv.github.io/spatial-qc-ledger/) · [Release downloads](https://github.com/vxxqv/spatial-qc-ledger/releases)

## Install and run the example

Requires Node.js 22 or newer. The package has no runtime dependencies.

```sh
npm install --global https://github.com/vxxqv/spatial-qc-ledger/releases/download/v0.2.0/spatial-qc-ledger-0.2.0.tgz
spatial-qc-ledger --version
```

Download or clone the source at the same tag to use the bundled exports. From its root run:

```sh
spatial-qc-ledger audit --manifest examples/pipeline.json --output ledger.json
spatial-qc-ledger verify --manifest examples/pipeline.json --report ledger.json
```

To share counts without embedding spot IDs, use `spatial-qc-ledger summary --manifest examples/pipeline.json --format tsv`. Compare how many original pairs are present with how many stayed at every step. See [summary fields and worked example](docs/stage-summary.md).

The example finds **6 → 5 → 4 → 2** spots across four synthetic stages. Two different slices use `spot-1` and the receipt keeps their histories distinct. The committed rosters and reasons were checked against an independent [base R replay](integrations/r/README.md) of the named filtering expressions. View the exact CLI receipt in the [browser example](https://vxxqv.github.io/spatial-qc-ledger/).

## Audit your own stage exports

1. Export a UTF-8 TSV roster per stage. Include literal `sample_id` and `spot_id` columns. Give each sample a stable label across all exports.
2. List the stages in [`pipeline.json`](examples/pipeline.json), in the order that you want audited. Store each TSV beside the manifest. Stage labels describe what your pipeline exported at that point.
3. Where a workflow provides an explicit reason for an exit or reentry, add the evidence TSV to the incoming stage. The columns are `sample_id`, `spot_id`, `event`, and `reason`. Review the [schema and examples](docs/format.md) for matching rules.
4. Review the receipt or open it in the browser viewer. Every observed exit can be located by stage. A reason without matching transition evidence is invalid. An undocumented exit is reported with a null reason.

An ID first appearing in a later stage is a **late entry**. A **reentry** is an ID that previously appeared and then left. Reentries require an explicit reason unless the manifest sets `allowUnexplainedReentry` to `true`. Data labels are compared literally, including leading zeros and case.

`audit` returns `0` on completion. With `--fail-on-unknown`, it writes the receipt and returns `1` if an exit or allowed reentry lacks evidence. An invalid input, mismatched replay, or I/O error returns `2`. Keep the exact inputs when saving a receipt, including line endings, so `verify` can reproduce it byte for byte.

## Evidence boundary

The ledger audits flat, explicitly exported membership tables. It uses caller-provided reasons and checks that each corresponds to an observed event. The result describes those exports and their recorded evidence. Dataset quality, causes of historical discrepancies, and appropriate biological exclusions need independent review.

- [Input and report schema](docs/format.md)
- [Base R export and independent check](integrations/r/README.md)
- [Export rosters from Bioconductor SpatialExperiment objects](integrations/r/spatialexperiment/README.md)
- [Versioned source archive for 0.1.3](https://doi.org/10.5281/zenodo.24664016)
- [License](LICENSE) · [Citation](CITATION.cff) · [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md)
