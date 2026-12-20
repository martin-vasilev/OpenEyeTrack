# Read legacy and compact OpenEyeTrack lab.js CSV exports.
# Requires jsonlite; returns a named list of sessions, including "" for unmarked rows.
read_openeyetrack <- function(path) {
  if (!requireNamespace("jsonlite", quietly = TRUE)) stop("Install jsonlite first.")
  dat <- read.csv(path, colClasses = "character", check.names = FALSE,
                  na.strings = NULL, stringsAsFactors = FALSE, fileEncoding = "UTF-8-BOM")
  sid <- dat$oet_session_id
  sid[is.na(sid)] <- ""
  result <- list()
  for (id in unique(sid)) {
    d <- dat[sid == id, , drop = FALSE]
    is_record <- !is.na(d$oet_record_type) & nzchar(d$oet_record_type)
    rec <- d[is_record, , drop = FALSE]
    records <- lapply(split(rec, rec$oet_record_type), function(x) {
      x <- x[order(as.integer(x$oet_chunk_index)), , drop = FALSE]
      lapply(x$oet_payload, jsonlite::fromJSON, simplifyVector = FALSE)
    })
    meta <- if (length(records$metadata)) records$metadata[[1]] else list()
    constants <- meta$sampleSchema$constants
    if (is.null(constants)) constants <- list()
    samples <- list()
    for (chunk in records$samples) {
      if (is.null(chunk$columns)) {
        decoded <- lapply(chunk, function(row) c(constants[setdiff(names(constants), names(row))], row))
      } else {
        cols <- unlist(chunk$columns, use.names = FALSE)
        decoded <- lapply(chunk$rows, function(row) {
          names(row) <- cols
          c(constants[setdiff(names(constants), cols)], row)
        })
        for (missing in chunk$missing) {
          i <- as.integer(missing[[1]]) + 1L
          j <- as.integer(missing[[2]]) + 1L
          decoded[[i]][cols[j]] <- NULL
        }
      }
      samples <- c(samples, decoded)
    }
    # Scalar sample values become data-frame columns. Preserve raw records as
    # sample_rows, so explicit JSON null and absent keys remain distinguishable.
    keys <- unique(unlist(lapply(samples, names), use.names = FALSE))
    samples_df <- if (!length(samples)) data.frame() else {
      columns <- lapply(keys, function(k) {
        vals <- lapply(samples, function(row) {
          x <- row[[k]]
          if (is.null(x)) NA else x
        })
        if (all(lengths(vals) == 1L)) unlist(vals, use.names = FALSE) else I(vals)
      })
      names(columns) <- keys
      as.data.frame(columns, check.names = FALSE, stringsAsFactors = FALSE)
    }
    flatten <- function(kind) unlist(records[[kind]], recursive = FALSE, use.names = FALSE)
    session <- list(metadata = meta, samples = samples_df, sample_rows = samples,
                    behavior = d[!is_record, , drop = FALSE], records = records,
                    markers = flatten("markers"), messages = flatten("messages"),
                    blinks = flatten("blinks"), lighting_windows = flatten("lighting_windows"))
    result <- c(result, setNames(list(session), id))
  }
  result
}
