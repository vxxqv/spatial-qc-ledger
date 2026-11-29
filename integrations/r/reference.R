# Run from this folder with Rscript --vanilla pilot.R.
read_fixture <- function(path) {
  table <- read.delim(path, colClasses = c(sample_id = "character", spot_id = "character"))
  table$key <- paste(table$sample_id, table$spot_id, sep = "/")
  if (anyDuplicated(table$key)) stop(paste("duplicate sample/spot key in", path))
  table
}

counts <- read_fixture("counts-summary.tsv")
coords <- read_fixture("coordinates.tsv")
umi <- read_fixture("umi-summary.tsv")

# Derive a neutral feature matrix from the two declared synthetic totals.
# f0 is outside the selected feature list. f1-f10 are selected.
features <- paste0("f", 0:10)
synthetic_counts <- matrix(0L, nrow = 11, ncol = nrow(counts),
                           dimnames = list(features, counts$key))
synthetic_counts["f0", ] <- counts$full_count_sum - counts$selected_count_sum
synthetic_counts["f1", ] <- counts$selected_count_sum
stopifnot(identical(unname(colSums(synthetic_counts)), as.numeric(counts$full_count_sum)))
stopifnot(identical(unname(colSums(synthetic_counts[features[-1], , drop = FALSE])),
                    as.numeric(counts$selected_count_sum)))

# Independently replay only the named intersection and threshold expressions
# in spacexr's pinned SpatialRNA.R and R/spacexr.R. No RCTD execution is required.
totals <- setNames(umi$nUMI, umi$key)
shared <- intersect(intersect(names(totals), coords$key), colnames(synthetic_counts))
apply_predicate <- function(keys, feature_names) {
  feature_total <- colSums(synthetic_counts[feature_names, keys, drop = FALSE])
  keys[totals[keys] >= 1 & totals[keys] <= 15 & feature_total >= 2]
}
raw_gate <- apply_predicate(shared, features)
selected_gate <- apply_predicate(raw_gate, features[-1])
stopifnot(identical(as.integer(lengths(list(counts$key, shared, raw_gate, selected_gate))),
                    c(6L, 5L, 4L, 2L)))

# Build the row-level ledger independently using exported summary fields.
all_keys <- sort(unique(c(counts$key, coords$key, umi$key)), method = "radix")
key_parts <- strsplit(all_keys, "/", fixed = TRUE)
ledger <- data.frame(sample_id = vapply(key_parts, `[`, "", 1L),
                     spot_id = vapply(key_parts, `[`, "", 2L),
                     in_counts = all_keys %in% counts$key,
                     in_coordinates = all_keys %in% coords$key,
                     in_nUMI = all_keys %in% umi$key)
ledger$shared <- ledger$in_counts & ledger$in_coordinates & ledger$in_nUMI
full_sum <- setNames(counts$full_count_sum, counts$key)[all_keys]
selected_sum <- setNames(counts$selected_count_sum, counts$key)[all_keys]
declared_umi <- totals[all_keys]
ledger$raw_gate <- ledger$shared & declared_umi >= 1 & declared_umi <= 15 & full_sum >= 2
ledger$selected_gate <- ledger$raw_gate & selected_sum >= 2
ledger$umi_disagrees <- ledger$shared & declared_umi != full_sum
ledger$first_exclusion <- vapply(seq_along(all_keys), function(i) {
  if (!ledger$shared[i]) {
    fields <- c("counts", "coordinates", "nUMI")
    present <- c(ledger$in_counts[i], ledger$in_coordinates[i], ledger$in_nUMI[i])
    return(paste0("missing_", paste(fields[!present], collapse = ",")))
  }
  if (declared_umi[i] < 1) return("umi_below_min")
  if (declared_umi[i] > 15) return("umi_above_max")
  if (full_sum[i] < 2) return("raw_count_below_min")
  if (selected_sum[i] < 2) return("selected_count_below_min")
  "retained"
}, "")
row.names(ledger) <- NULL
stopifnot(identical(all_keys[ledger$shared], shared),
          identical(all_keys[ledger$raw_gate], raw_gate),
          identical(all_keys[ledger$selected_gate], selected_gate),
          length(unique(counts$spot_id)) < nrow(counts))
expected <- read.delim("expected-ledger.tsv")
stopifnot(identical(ledger, expected))
write.table(ledger, stdout(), sep = "\t", quote = FALSE, row.names = FALSE)
message("PASS: 6 input spots -> 5 shared -> 4 raw threshold -> 2 selected-feature threshold")
