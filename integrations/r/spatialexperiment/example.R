# Run from the repository root with one unused output directory.
args <- commandArgs(trailingOnly = TRUE)
if (length(args) != 1L) stop("supply an unused example output directory")
source("integrations/r/spatialexperiment/export-roster.R")

before <- SpatialExperiment::SpatialExperiment(
  assays = list(counts = matrix(seq_len(8L), nrow = 2L)),
  colData = S4Vectors::DataFrame(
    sample_id = c("01", "01", "02", "02"),
    spot_id = c("001", "002", "001", "003")
  ),
  spatialCoords = cbind(x = 1:4, y = 5:8)
)
# A synthetic processing step exported these columns in a different order.
after <- before[, c(3L, 1L)]

out <- args[[1L]]
if (file.exists(out) || !dir.create(out, recursive = TRUE)) {
  stop("could not create a fresh output directory: ", out)
}
export_spatialexperiment_roster(before, file.path(out, "before.tsv"))
export_spatialexperiment_roster(after, file.path(out, "after.tsv"))

# This explicit example decision is external to the metadata exporter.
write_new_utf8_lines(c(
  "sample_id\tspot_id\tevent\treason",
  "01\t002\texit\tExcluded by the synthetic review list"
), file.path(out, "after-evidence.tsv"))
write_new_utf8_lines(c(
  "{",
  '  "format": "spatial-qc-ledger/manifest-v1",',
  '  "stages": [',
  '    { "id": "before", "roster": "before.tsv" },',
  '    { "id": "after", "roster": "after.tsv", "evidence": "after-evidence.tsv" }',
  "  ]",
  "}"
), file.path(out, "pipeline.json"))
message("Exported native rosters with 4 before and 2 after spots.")
