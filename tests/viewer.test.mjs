import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Load the same classic script used by the standalone, offline viewer.
const source = readFileSync(new URL("../site/viewer.js", import.meta.url), "utf8");
const viewer = vm.runInNewContext(source + "\n({ filterHistories, hasMissingEvidence });", {
  document: { getElementById: () => ({ addEventListener() {} }) },
  location: { protocol: "file:" },
});

const selected = { from: "review", to: "final" };
const earlier = { from: "raw", to: "review" };
const event = (kind, stage, reason = null) => ({ kind, ...stage, reason });
const history = (id, events) => ({
  id,
  events,
  search: ["sample-a", id],
  missingEvidence: events.some(viewer.hasMissingEvidence),
});
const spots = [
  history("explained", [event("exit", selected, "Recorded QC reason")]),
  history("unknown-exit", [event("exit", selected)]),
  history("unknown-reentry", [event("exit", earlier, "Recorded reason"), event("reentry", selected)]),
  history("earlier-unknown", [event("exit", earlier), event("reentry", selected, "Recorded return")]),
  history("late-entry", [event("late_entry", selected)]),
];

function ids(mode, transition = selected, search = "") {
  return viewer.filterHistories(spots, mode, search, transition).map(({ id }) => id);
}

test("limits missing evidence to exits and reentries in the selected transition", () => {
  assert.deepEqual(ids("transition-unknown"), ["unknown-exit", "unknown-reentry"]);
  assert.deepEqual(ids("transition-unknown", earlier), ["earlier-unknown"]);
  assert.deepEqual(ids("transition-unknown", undefined, "reentry"), ["unknown-reentry"]);
  assert.deepEqual(ids("transition-unknown", null), []);
});

test("retains the all-transition missing and selected-transition affected filters", () => {
  assert.deepEqual(ids("unknown"), ["unknown-exit", "unknown-reentry", "earlier-unknown"]);
  assert.deepEqual(ids("transition"), spots.map(({ id }) => id));
});
