source("integrations/r/spatialexperiment/export-roster.R")

check_roster <- function() {
  work <- tempfile("spatial-roster-")
  stopifnot(dir.create(work))
  on.exit(unlink(work, recursive = TRUE))
  out <- file.path(work, "roster.tsv")

  spe <- SpatialExperiment::SpatialExperiment(
    assays = list(counts = matrix(1:3, nrow = 1L)),
    colData = S4Vectors::DataFrame(
      sample_id = c("01", "01", "02"),
      barcode = factor(c("001", "002", "001"))
    ),
    spatialCoords = cbind(x = 1:3, y = 4:6)
  )
  export_spatialexperiment_roster(spe[, 3:1], out, spot_column = "barcode")
  expected <- "sample_id\tspot_id\n02\t001\n01\t002\n01\t001\n"
  stopifnot(identical(readBin(out, "raw", n = 500L), charToRaw(expected)))

  expect_error <- function(expr, expected_message) {
    result <- tryCatch({
      force(expr)
      NULL
    }, error = conditionMessage)
    stopifnot(!is.null(result), grepl(expected_message, result, fixed = TRUE))
  }
  expect_error(export_spatialexperiment_roster(spe, out, spot_column = "barcode"), "output already exists")
  stopifnot(identical(readBin(out, "raw", n = 500L), charToRaw(expected)))

  new_path <- file.path(work, "invalid.tsv")
  expect_error(export_spatialexperiment_roster(spe, new_path), "must contain exactly one")
  for (value in list(c("001", NA, "003"), c("001", "\u00a0", "003"), c("001", "a\tb", "003"))) {
    modified <- spe
    SummarizedExperiment::colData(modified)$barcode <- value
    expect_error(export_spatialexperiment_roster(modified, new_path, spot_column = "barcode"), "must be nonmissing")
  }

  modified <- spe
  SummarizedExperiment::colData(modified)$barcode <- c("001", "001", "001")
  expect_error(export_spatialexperiment_roster(modified, new_path, spot_column = "barcode"), "duplicate sample and spot pair")
  SummarizedExperiment::colData(modified)$barcode <- c(1L, 2L, 1L)
  expect_error(export_spatialexperiment_roster(modified, new_path, spot_column = "barcode"), "must be a character or factor")
  stopifnot(!file.exists(new_path))

  SummarizedExperiment::colData(modified)$barcode <- c("001", "\u0661", "001")
  export_spatialexperiment_roster(modified, new_path, spot_column = "barcode")
  expected_utf8 <- enc2utf8("sample_id\tspot_id\n01\t001\n01\t\u0661\n02\t001\n")
  stopifnot(identical(readBin(new_path, "raw", n = 500L), charToRaw(expected_utf8)))

  out_empty <- file.path(work, "empty.tsv")
  export_spatialexperiment_roster(spe[, integer()], out_empty, spot_column = "barcode")
  stopifnot(identical(readLines(out_empty), "sample_id\tspot_id"))
}

check_roster()
message("Verified literal IDs and row order, shared spot labels, empty roster, input validation, and no overwrite.")
