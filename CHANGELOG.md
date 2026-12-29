# Changelog

## 0.2.0

- Export counts-only stage summaries in JSON or TSV with the new `summary` command and `summarize` JavaScript API.
- Distinguish returning members from uninterrupted retention and count documented versus missing reasons.
- Check transition balances in the viewer and display retained pairs and net change together. Full receipts remain byte-compatible.

## 0.1.4

- Verify native SpatialExperiment roster exports in CI using the pinned R package reference.
- Show the exact native export setup alongside the existing receipt replay.

## 0.1.3

- Report the packaged version when you run `--version`.
- Keep the installation guide aligned with the current release downloads.

## 0.1.2

- Reject duplicate JSON properties before auditing or verifying a stage manifest. The error names the repeated property and its line.
- Preserve the existing receipt format and output for valid manifests.

## 0.1.1

- Filter the browser's missing evidence panel by the selected transition.
- Add a synthetic SpatialExperiment roster export and replay example.

## 0.1.0

- Audit ordered spatial spot rosters, observed exits and reentries, and linked evidence.
- Verify a saved ledger against its exported inputs and inspect it in the browser.
