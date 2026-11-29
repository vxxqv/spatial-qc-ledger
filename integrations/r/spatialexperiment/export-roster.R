# Read stable spot identities without opening the assays.
spatialexperiment_ids <- function(metadata, column) {
  if (!is.character(column) || length(column) != 1L || is.na(column) || !nzchar(column)) {
    stop("supply a single colData column name", call. = FALSE)
  }
  if (sum(names(metadata) == column, na.rm = TRUE) != 1L) {
    stop(sprintf("colData must contain exactly one %s column", sQuote(column)), call. = FALSE)
  }
  ids <- metadata[[column]]
  if ((!is.character(ids) && !is.factor(ids)) || !is.null(dim(ids))) {
    stop(sprintf("%s IDs must be a character or factor vector", sQuote(column)), call. = FALSE)
  }
  ids <- enc2utf8(as.character(ids))
  if (anyNA(ids) || !all(validUTF8(ids)) ||
      any(grepl("(*UTF)^[\\p{Z}\\x{FEFF}]*\\z", ids, perl = TRUE)) ||
      any(grepl("(*UTF)\\p{Cc}", ids, perl = TRUE))) {
    stop(
      sprintf("%s IDs must be nonmissing, nonblank UTF-8 without control characters", sQuote(column)),
      call. = FALSE
    )
  }
  ids
}

write_new_utf8_lines <- function(lines, path) {
  if (file.exists(path)) stop("output already exists: ", path, call. = FALSE)
  output <- file(path, open = "wbx")
  on.exit(close(output))
  writeLines(enc2utf8(lines), output, useBytes = TRUE)
  invisible(path)
}

export_spatialexperiment_roster <- function(spe, path, sample_column = "sample_id", spot_column = "spot_id") {
  if (!inherits(spe, "SpatialExperiment")) stop("expected a SpatialExperiment", call. = FALSE)
  metadata <- SummarizedExperiment::colData(spe)
  sample_ids <- spatialexperiment_ids(metadata, sample_column)
  spot_ids <- spatialexperiment_ids(metadata, spot_column)
  pairs <- paste(sample_ids, spot_ids, sep = "\t", recycle0 = TRUE)
  duplicate_row <- anyDuplicated(pairs)
  if (duplicate_row > 0L) stop("duplicate sample and spot pair at column ", duplicate_row, call. = FALSE)
  write_new_utf8_lines(c("sample_id\tspot_id", pairs), path)
}
