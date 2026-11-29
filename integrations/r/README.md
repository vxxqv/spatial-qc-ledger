# Reproduce the synthetic stage exports in base R

This fixture demonstrates two different meanings of “count” using the documented shape of the current `spacexr` filtering expressions. It uses a synthetic feature matrix and three metadata tables. The reference independently computes the intersection of count, coordinate, and declared UMI keys and the two stages of inclusive thresholds. It checks its result against a hand-labelled ledger.

From the project root, choose an unused directory and run:

```sh
Rscript --vanilla integrations/r/export-pilot.R integrations/r generated-rosters
node integrations/r/check-exports.mjs generated-rosters
```

The exporter lists the observed rosters and one explicit reason per excluded spot in this synthetic example. Some inputs intentionally contain only a coordinate row or give different declared and computed totals. An inclusive threshold boundary survives. Those distinctions are visible in `expected-ledger.tsv`.

The CLI does not receive the feature matrix or these numeric filtering rules. It audits the exported rosters and the reason table. The replay uses the source expressions at `ccc43442cd5b4e3b05cddeeff32afdfce0d9d483` and makes no claim about the cause of an earlier version's reported issue. [Source intersection](https://github.com/dmcable/spacexr/blob/ccc43442cd5b4e3b05cddeeff32afdfce0d9d483/R/SpatialRNA.R#L100-L107) · [Source thresholds](https://github.com/dmcable/spacexr/blob/ccc43442cd5b4e3b05cddeeff32afdfce0d9d483/R/SpatialRNA.R#L205-L210) · [Reported issue](https://github.com/dmcable/spacexr/issues/260)
