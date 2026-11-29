import assert from "node:assert/strict";
import test from "node:test";
import { LEDGER_LIMITS, LedgerError, reconcile } from "../src/ledger.mjs";

const rosterHeader = "sample_id\tspot_id";
const evidenceHeader = "sample_id\tspot_id\tevent\treason";

function tsv(header, rows) {
  return [header, ...rows.map((row) => row.join("\t"))].join("\n");
}

function stage(id, spots, evidence) {
  const roster = { id, tsv: tsv(rosterHeader, spots) };
  if (evidence !== undefined) roster.evidenceTsv = tsv(evidenceHeader, evidence);
  return roster;
}

function rejects(code, message, action) {
  assert.throws(action, (error) => error instanceof LedgerError && error.code === code && message.test(error.message));
}

test("tracks the synthetic pilot as observed transitions with only declared reasons", () => {
  const a1 = ["slice-a", "spot-1"];
  const a2 = ["slice-a", "spot-2"];
  const a3 = ["slice-a", "spot-3"];
  const a4 = ["slice-a", "spot-4"];
  const b1 = ["slice-b", "spot-1"];
  const b2 = ["slice-b", "spot-2"];
  const result = reconcile([
    stage("counts", [b2, a1, a2, a3, a4, b1]),
    stage("shared", [a1, a2, a3, b1, b2], [[...a4, "exit", "missing_coordinates,nUMI"]]),
    stage("full", [a1, a2, b1, b2], [[...a3, "exit", "umi_above_max"]]),
    stage("selected", [b1, b2], [
      [...a2, "exit", "selected_count_below_min"],
      [...a1, "exit", "selected_count_below_min"],
    ]),
  ]);

  assert.equal(result.schemaVersion, 1);
  assert.deepEqual(result.stages, [
    { id: "counts", rows: 6 }, { id: "shared", rows: 5 },
    { id: "full", rows: 4 }, { id: "selected", rows: 2 },
  ]);
  assert.deepEqual(result.transitions.map((edge) => [edge.from, edge.to, edge.retained, edge.exited]), [
    ["counts", "shared", 5, 1], ["shared", "full", 4, 1], ["full", "selected", 2, 2],
  ]);
  assert.ok(result.transitions.every((edge) => edge.unknownExits === 0 && edge.reentered === 0 && edge.lateEntries === 0));
  assert.deepEqual(result.spots.map(({ sampleId, spotId }) => [sampleId, spotId]), [b2, a1, a2, a3, a4, b1]);
  assert.equal(result.spots[0].firstExit, null);
  assert.deepEqual(result.spots[1].firstExit, {
    kind: "exit", from: "full", to: "selected", reason: "selected_count_below_min", evidenceRow: 3,
  });
  assert.equal(result.spots[4].firstExit.reason, "missing_coordinates,nUMI");
  assert.equal(result.spots[5].firstExit, null);
});

test("keeps the first exit across explained reentries and separates first late appearance", () => {
  const original = ["S", "spot-1"];
  const newFirst = ["S", "spot-3"];
  const newSecond = ["S", "spot-2"];
  const result = reconcile([
    stage("input", [original]),
    stage("removed", [], [[...original, "exit", "manual filter annotation"]]),
    stage("reviewed", [newFirst, original, newSecond], [[...original, "reentry", "  reviewed  "]]),
    stage("export", [newSecond, newFirst]),
  ]);

  const [spot, first, second] = result.spots;
  assert.deepEqual(result.transitions[1], {
    from: "removed", to: "reviewed", retained: 0, exited: 0, reentered: 1, lateEntries: 2,
    unknownExits: 0, unknownReentries: 0,
  });
  assert.equal(spot.firstStage, "input");
  assert.equal(spot.firstExit.reason, "manual filter annotation");
  assert.deepEqual(spot.events, [
    { kind: "exit", from: "input", to: "removed", reason: "manual filter annotation", evidenceRow: 2 },
    { kind: "reentry", from: "removed", to: "reviewed", reason: "  reviewed  ", evidenceRow: 2 },
    { kind: "exit", from: "reviewed", to: "export", reason: null, evidenceRow: null },
  ]);
  for (const [newSpot, id] of [[first, "spot-3"], [second, "spot-2"]]) {
    assert.equal(newSpot.spotId, id);
    assert.equal(newSpot.firstStage, "reviewed");
    assert.equal(newSpot.firstExit, null);
    assert.deepEqual(newSpot.events, [
      { kind: "late_entry", from: "removed", to: "reviewed", reason: null, evidenceRow: null },
    ]);
  }
  assert.equal(result.transitions[2].unknownExits, 1);
});

test("rejects an unexplained reentry unless explicitly allowed and keeps unknown evidence null", () => {
  const spot = ["slide", "spot"];
  const stages = [stage("seen", [spot]), stage("out", []), stage("back", [spot])];
  rejects("unexplained_reentry", /"slide" \/ "spot".*"back"/, () => reconcile(stages));
  const result = reconcile(stages, { allowUnexplainedReentry: true });
  assert.equal(result.transitions[0].unknownExits, 1);
  assert.equal(result.transitions[1].unknownReentries, 1);
  assert.deepEqual(result.spots[0].events[1], { kind: "reentry", from: "out", to: "back", reason: null, evidenceRow: null });
  rejects("invalid_options", /must be a boolean/, () => reconcile(stages, { allowUnexplainedReentry: "true" }));
  rejects("invalid_options", /must be an object/, () => reconcile(stages, null));
});

test("compares literal composite keys and reads UTF-8 BOM, CRLF, reordered and extra columns", () => {
  const result = reconcile([
    {
      id: "first",
      tsv: "\ufeffspot_id\tignored\tsample_id\r\nβ/c\tx\ta\r\nc\tx\ta/β\r\nSpot\tx\tA\r\nspot\tx\tA \r\n",
    },
    stage("second", [["a/β", "c"], ["a", "β/c"], ["A", "Spot"], ["A", "spot"]]),
  ]);
  assert.deepEqual(result.spots.map(({ sampleId, spotId }) => [sampleId, spotId]), [
    ["a", "β/c"], ["a/β", "c"], ["A", "Spot"], ["A ", "spot"], ["A", "spot"],
  ]);
  assert.equal(result.transitions[0].retained, 3);
  assert.equal(result.transitions[0].lateEntries, 1);
  assert.equal(result.transitions[0].exited, 1);
  assert.equal(result.transitions[0].unknownExits, 1);
  assert.equal(result.spots[3].firstExit.reason, null);
});

test("preflights repeated composite keys and misleading evidence", () => {
  const row = ["sample", "X"];
  const evidence = [...row, "exit", "excluded"];
  const initial = stage("input", [row]);
  rejects("duplicate_spot", /line 3 repeats .*from line 2/, () => reconcile([
    initial, stage("filtered", [row, row]),
  ]));
  rejects("invalid_evidence", /first stage has no incoming transition/, () => reconcile([
    stage("input", [row], []), stage("filtered", []),
  ]));
  rejects("invalid_evidence", /repeats evidence/, () => reconcile([
    initial, stage("filtered", [], [evidence, [...row, "reentry", "contradictory"]]),
  ]));
  rejects("unused_evidence", /does not match an observed exit/, () => reconcile([
    initial, stage("filtered", [row], [evidence]),
  ]));
  rejects("unused_evidence", /does not match an observed reentry/, () => reconcile([
    stage("input", []), stage("filtered", [row], [[...row, "reentry", "wrong event"]]),
  ]));
  rejects("invalid_evidence", /event must be exit or reentry/, () => reconcile([
    initial, stage("filtered", [], [[...row, "dropped", "wrong event"]]),
  ]));
  rejects("invalid_evidence", /reason must be nonblank/, () => reconcile([
    initial, stage("filtered", [], [[...row, "exit", "  "]]),
  ]));
});

test("validates stage metadata, roster shape and literal field availability", () => {
  const second = stage("second", []);
  for (const [input, pattern] of [
    [null, /ordered stages/],
    [[second], /ordered stages/],
    [[null, second], /needs an id/],
    [[second, second], /duplicate stage id/],
    [[{ id: " ", tsv: rosterHeader }, second], /stage 1 id/],
    [[{ id: "first\ud800", tsv: rosterHeader }, second], /stage 1 id/],
  ]) {
    rejects("invalid_stages", pattern, () => reconcile(input));
  }

  for (const [input, pattern] of [
    [undefined, /well-formed TSV text/],
    [`${rosterHeader}\nA\t\ud800`, /well-formed TSV text/],
    ["", /missing its TSV header/],
    ["sample_id\tbarcode", /missing required column "spot_id"/],
    ["sample_id\tspot_id\tspot_id", /repeated column/],
    [`${rosterHeader}\nA`, /line 2 has 1 fields, expected 2/],
    [`${rosterHeader}\nA\t`, /line 2 spot_id must be nonblank/],
    [`${rosterHeader}\nA\tspot\0`, /invalid separator/],
    [`${rosterHeader}\nA\tspot\u0001`, /contain no control characters/],
    [`${rosterHeader}\n\n`, /line 2 is blank/],
  ]) {
    rejects("invalid_tsv", pattern, () => reconcile([{ id: "first", tsv: input }, second]));
  }
  assert.deepEqual(reconcile([stage("first", []), second]).spots, []);
});

test("checks combined bytes and per-line shape before allocating an unbounded roster", () => {
  const second = stage("second", []);
  rejects("limit_exceeded", /line 2 exceeds/, () => reconcile([
    { id: "first", tsv: `${rosterHeader}\n${"A".repeat(64 * 1024 + 1)}\tspot` }, second,
  ]));
  const repeated = "x".repeat(Math.ceil(LEDGER_LIMITS.maxBytes / LEDGER_LIMITS.maxStages) + 1);
  rejects("limit_exceeded", /combined stage and evidence input exceeds/, () => reconcile(
    Array.from({ length: LEDGER_LIMITS.maxStages }, (_, index) => ({ id: `stage-${index}`, tsv: repeated })),
  ));
});
