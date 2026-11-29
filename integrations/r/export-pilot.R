# Generate the observed rosters and declared reasons for the synthetic example.
# Usage: Rscript --vanilla integrations/r/export-pilot.R integrations/r output-dir
args <- commandArgs(trailingOnly = TRUE)
if (length(args) != 2L) stop("supply the fixture directory and a fresh output directory")
input <- normalizePath(args[1], mustWork = TRUE)
out <- args[2]
if (file.exists(out)) stop("the output directory already exists")
if (!dir.create(out, recursive = TRUE)) stop("could not create output directory")

# The independent base-R replay verifies the manually labelled expected ledger.
reference <- new.env(parent = globalenv())
invisible(capture.output(source(file.path(input, "reference.R"), local = reference,
                                chdir = TRUE, encoding = "UTF-8")))
rows <- reference$ledger
key_columns <- c("sample_id", "spot_id")
stages <- list(
  `count-summary` = rows$in_counts,
  `shared-inputs` = rows$shared,
  `full-count-threshold` = rows$raw_gate,
  `selected-feature-threshold` = rows$selected_gate
)
labels <- c(
  "missing_coordinates,nUMI" = "Missing coordinate and declared UMI rows",
  "umi_above_max" = "Declared UMI total exceeds the synthetic maximum",
  "selected_count_below_min" = "Selected-feature total is below the declared minimum"
)
for (i in seq_along(stages)) {
  stage <- names(stages)[i]
  write.table(rows[stages[[i]], key_columns, drop = FALSE],
              file.path(out, paste0(stage, ".tsv")), sep = "\t", quote = FALSE,
              row.names = FALSE, eol = "\n", fileEncoding = "UTF-8")
  if (i > 1L) {
    exited <- stages[[i - 1L]] & !stages[[i]]
    evidence <- rows[exited, key_columns, drop = FALSE]
    evidence$event <- rep("exit", nrow(evidence))
    evidence$reason <- unname(labels[rows$first_exclusion[exited]])
    if (anyNA(evidence$reason)) stop("include a declared reason for every synthetic exit")
    write.table(evidence, file.path(out, paste0(stage, "-evidence.tsv")),
                sep = "\t", quote = FALSE, row.names = FALSE, eol = "\n",
                fileEncoding = "UTF-8")
  }
}

message("Exported stage rosters with 6, 5, 4, and 2 observed spots.")
