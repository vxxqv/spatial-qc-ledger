# Audit rosters from SpatialExperiment objects

Use this adapter when each pipeline stage returns a Bioconductor `SpatialExperiment`. It reads only two columns from `colData()`. Each observation becomes a `sample_id` and `spot_id` pair in the object's current column order. [SpatialExperiment documentation](https://bioconductor.org/packages/SpatialExperiment)

## Run the synthetic example

Install `SpatialExperiment` with BiocManager in R. Use an R version supported by your Bioconductor release and Node.js 22 or newer.

```r
if (!requireNamespace("BiocManager", quietly = TRUE)) install.packages("BiocManager")
BiocManager::install("SpatialExperiment")
```

From the repository root, use an unused output directory.

```sh
Rscript --vanilla integrations/r/spatialexperiment/example.R build/spatialexperiment-example
node bin/spatial-qc-ledger.mjs audit --manifest build/spatialexperiment-example/pipeline.json --output build/spatialexperiment-example/ledger.json
node bin/spatial-qc-ledger.mjs verify --manifest build/spatialexperiment-example/pipeline.json --report build/spatialexperiment-example/ledger.json
node integrations/r/spatialexperiment/check-receipt.mjs build/spatialexperiment-example/ledger.json
```

The first stage has four spots and the reordered second stage has two. Spot `001` stays present in each of samples `01` and `02`. The exit of `01`/`002` has an explicit reason from `after-evidence.tsv`. The exit of `02`/`003` has a null reason. `verify` replays the same manifest, rosters, and evidence and compares the receipt byte for byte. The last command checks the expected counts, keys, and reasons separately.

The [CI workflow](../../../.github/workflows/ci.yml) runs these checks from source with R 4.6.1, Bioconductor 3.23, SpatialExperiment 1.22.0, and Node.js 24. It also checks that `audit --fail-on-unknown` writes a replayable receipt and exits `1` for the undocumented exit.

## Export your stages

Record stable sample and spot IDs in `colData()` before subsetting, reordering, or renaming observations. Use the same identity columns in each stage. Keep identifiers as character strings, especially when they have leading zeros. If existing barcodes are observation column names, copy them into a `colData()` column before changing names, after checking they are stable within each sample.

```r
source("integrations/r/spatialexperiment/export-roster.R")
export_spatialexperiment_roster(before, "before.tsv", spot_column = "barcode")
export_spatialexperiment_roster(after, "after.tsv", spot_column = "barcode")
```

The default source columns are `sample_id` and `spot_id`. Pass `sample_column` or `spot_column` for a different source name. The output uses the ledger's required headers regardless of input column names. Both source columns must supply character or factor labels. The exporter preserves labels literally and checks for missing and blank IDs, invalid UTF-8, control characters, and repeated pairs within the same stage. A spot label can appear in multiple samples. An empty stage writes just the header. Existing files are preserved.

Put each roster beside your manifest and list the stages in order. Add reasons from the processing step as separate incoming evidence where available. Keep those inputs and the saved receipt together for exact replay. [Manifest and evidence format](../../../docs/format.md)

Run the adapter checks with `Rscript --vanilla integrations/r/spatialexperiment/check-roster.R`.
