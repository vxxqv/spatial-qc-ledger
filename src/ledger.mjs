import { stageSummary } from './summary.mjs';

const MiB = 1024 * 1024;

export const LEDGER_LIMITS = Object.freeze({
  maxStages: 16,
  maxBytes: 64 * MiB,
  maxRows: 500_000,
  maxSpots: 100_000,
});

const MAX_LINE_LENGTH = 64 * 1024;
const MAX_KEY_LENGTH = 1024;
const MAX_REASON_LENGTH = 1024;
const CONTROL = /\p{Cc}/u;
const ROSTER_COLUMNS = ["sample_id", "spot_id"];
const EVIDENCE_COLUMNS = [...ROSTER_COLUMNS, "event", "reason"];

/** An invalid or unauditable set of stage inputs. */
export class LedgerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "LedgerError";
    this.code = code;
  }
}

function validateText(value, maximum, context, code) {
  if (typeof value !== "string" || !value.isWellFormed() || !value.trim() || value.length > maximum || CONTROL.test(value)) {
    throw new LedgerError(code, `${context} must be nonblank, at most ${maximum} characters, and contain no control characters`);
  }
}

function stageInputs(stages) {
  if (!Array.isArray(stages) || stages.length < 2 || stages.length > LEDGER_LIMITS.maxStages) {
    throw new LedgerError("invalid_stages", `expected 2 to ${LEDGER_LIMITS.maxStages} ordered stages`);
  }
  const ids = new Set();
  let bytes = 0;
  for (const [index, stage] of stages.entries()) {
    if (!stage || typeof stage !== "object" || Array.isArray(stage)) {
      throw new LedgerError("invalid_stages", `stage ${index + 1} needs an id and TSV roster`);
    }
    validateText(stage.id, 128, `stage ${index + 1} id`, "invalid_stages");
    if (ids.has(stage.id)) {
      throw new LedgerError("invalid_stages", `duplicate stage id ${JSON.stringify(stage.id)}`);
    }
    ids.add(stage.id);
    if (index === 0 && stage.evidenceTsv !== undefined) {
      throw new LedgerError("invalid_evidence", "the first stage has no incoming transition for evidence");
    }
    const texts = [stage.tsv];
    if (stage.evidenceTsv !== undefined) texts.push(stage.evidenceTsv);
    for (const text of texts) {
      if (typeof text !== "string" || !text.isWellFormed()) {
        throw new LedgerError("invalid_tsv", `stage ${JSON.stringify(stage.id)} requires well-formed TSV text`);
      }
      bytes += Buffer.byteLength(text, "utf8");
      if (bytes > LEDGER_LIMITS.maxBytes) {
        throw new LedgerError("limit_exceeded", `combined stage and evidence input exceeds ${LEDGER_LIMITS.maxBytes} bytes`);
      }
    }
  }
}

function readTsv(text, required, label, budget, visit) {
  let start = text.startsWith("\uFEFF") ? 1 : 0;
  let lineNumber = 0;
  let columns;
  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline < 0 ? text.length : newline;
    if (end - start > MAX_LINE_LENGTH) {
      throw new LedgerError("limit_exceeded", `${label} line ${lineNumber + 1} exceeds ${MAX_LINE_LENGTH} characters`);
    }
    let line = text.slice(start, end);
    if (newline >= 0 && line.endsWith("\r")) line = line.slice(0, -1);
    start = end + 1;
    lineNumber += 1;
    const location = `${label} line ${lineNumber}`;
    if (!line || line.includes("\r") || line.includes("\0")) {
      throw new LedgerError("invalid_tsv", `${location} is blank or contains an invalid separator`);
    }
    const fields = line.split("\t");
    if (lineNumber === 1) {
      columns = new Map();
      for (const [index, name] of fields.entries()) {
        if (!name.trim() || CONTROL.test(name) || columns.has(name)) {
          throw new LedgerError("invalid_tsv", `${location} has an empty, invalid, or repeated column`);
        }
        columns.set(name, index);
      }
      for (const name of required) {
        if (!columns.has(name)) {
          throw new LedgerError("invalid_tsv", `${location} is missing required column ${JSON.stringify(name)}`);
        }
      }
      continue;
    }
    if (fields.length !== columns.size) {
      throw new LedgerError("invalid_tsv", `${location} has ${fields.length} fields, expected ${columns.size}`);
    }
    budget.rows += 1;
    if (budget.rows > LEDGER_LIMITS.maxRows) {
      throw new LedgerError("limit_exceeded", `combined input exceeds ${LEDGER_LIMITS.maxRows} TSV data rows`);
    }
    const sampleId = fields[columns.get("sample_id")];
    const spotId = fields[columns.get("spot_id")];
    validateText(sampleId, MAX_KEY_LENGTH, `${location} sample_id`, "invalid_tsv");
    validateText(spotId, MAX_KEY_LENGTH, `${location} spot_id`, "invalid_tsv");
    // NUL cannot occur in either component, so distinct literal pairs stay distinct.
    const key = `${sampleId}\0${spotId}`;
    visit(key, { sampleId, spotId, lineNumber }, fields, columns, location);
  }
  if (!columns) throw new LedgerError("invalid_tsv", `${label} is missing its TSV header`);
}

function readRoster(stage, budget) {
  const roster = new Map();
  readTsv(stage.tsv, ROSTER_COLUMNS, `stage ${JSON.stringify(stage.id)} roster`, budget,
    (key, spot, _fields, _columns, location) => {
      const first = roster.get(key);
      if (first) {
        throw new LedgerError("duplicate_spot", `${location} repeats ${formatSpot(spot)} from line ${first.lineNumber}`);
      }
      if (roster.size >= LEDGER_LIMITS.maxSpots) {
        throw new LedgerError("limit_exceeded", `${location} exceeds ${LEDGER_LIMITS.maxSpots} spots in a stage`);
      }
      roster.set(key, spot);
    });
  return roster;
}

function readEvidence(stage, budget) {
  const evidence = new Map();
  if (stage.evidenceTsv === undefined) return evidence;
  readTsv(stage.evidenceTsv, EVIDENCE_COLUMNS, `stage ${JSON.stringify(stage.id)} evidence`, budget,
    (key, spot, fields, columns, location) => {
      const kind = fields[columns.get("event")];
      const reason = fields[columns.get("reason")];
      if (kind !== "exit" && kind !== "reentry") {
        throw new LedgerError("invalid_evidence", `${location} event must be exit or reentry`);
      }
      validateText(reason, MAX_REASON_LENGTH, `${location} reason`, "invalid_evidence");
      if (evidence.has(key)) {
        throw new LedgerError("invalid_evidence", `${location} repeats evidence for ${formatSpot(spot)}`);
      }
      if (evidence.size >= LEDGER_LIMITS.maxSpots) {
        throw new LedgerError("limit_exceeded", `${location} exceeds ${LEDGER_LIMITS.maxSpots} evidence records in a stage`);
      }
      evidence.set(key, { spot, kind, reason });
    });
  return evidence;
}

function formatSpot({ sampleId, spotId }) {
  return `${JSON.stringify(sampleId)} / ${JSON.stringify(spotId)}`;
}

function addSpot(spots, key, { sampleId, spotId }, stage) {
  if (spots.size >= LEDGER_LIMITS.maxSpots) {
    throw new LedgerError("limit_exceeded", `the ledger exceeds ${LEDGER_LIMITS.maxSpots} distinct sample and spot pairs`);
  }
  const spot = { sampleId, spotId, firstStage: stage, firstExit: null, events: [] };
  spots.set(key, spot);
  return spot;
}

function eventFor(evidence, key, kind, { from, to }) {
  const record = evidence.get(key);
  if (record && record.kind === kind) {
    evidence.delete(key);
    return { kind, from, to, reason: record.reason, evidenceRow: record.spot.lineNumber };
  }
  return { kind, from, to, reason: null, evidenceRow: null };
}

function compare(previous, current, spots, evidence, from, to, allowUnexplainedReentry) {
  const transition = {
    from, to, retained: 0, exited: 0, reentered: 0, lateEntries: 0,
    unknownExits: 0, unknownReentries: 0,
  };
  for (const key of previous.keys()) {
    if (current.has(key)) {
      transition.retained += 1;
      continue;
    }
    const spot = spots.get(key);
    const event = eventFor(evidence, key, "exit", transition);
    spot.events.push(event);
    spot.firstExit ??= event;
    transition.exited += 1;
    if (event.reason === null) transition.unknownExits += 1;
  }

  let unexplained;
  for (const [key, row] of current) {
    if (previous.has(key)) continue;
    const existing = spots.get(key);
    if (!existing) {
      const spot = addSpot(spots, key, row, to);
      spot.events.push(eventFor(evidence, key, "late_entry", transition));
      transition.lateEntries += 1;
      continue;
    }
    const event = eventFor(evidence, key, "reentry", transition);
    existing.events.push(event);
    transition.reentered += 1;
    if (event.reason === null) {
      transition.unknownReentries += 1;
      unexplained ??= existing;
    }
  }
  if (evidence.size) {
    const record = evidence.values().next().value;
    throw new LedgerError("unused_evidence", `stage ${JSON.stringify(to)} evidence line ${record.spot.lineNumber} does not match an observed ${record.kind} for ${formatSpot(record.spot)}`);
  }
  if (unexplained && !allowUnexplainedReentry) {
    throw new LedgerError("unexplained_reentry", `${formatSpot(unexplained)} reenters at stage ${JSON.stringify(to)} without declared evidence`);
  }
  return transition;
}

/**
 * Reconcile plain, unquoted TSV inventories in supplied stage order. Extra
 * columns are ignored. Both key fields are case-sensitive and compared exactly.
 * An optional evidence TSV on the destination stage names observed exit or
 * reentry events. A missing reason stays null. Reentry without evidence is an
 * error by default. A spot first observed after the first stage is a late entry.
 */
export function reconcile(stages, options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new LedgerError("invalid_options", "reconciliation options must be an object");
  }
  const { allowUnexplainedReentry = false } = options;
  if (typeof allowUnexplainedReentry !== "boolean") {
    throw new LedgerError("invalid_options", "allowUnexplainedReentry must be a boolean");
  }
  stageInputs(stages);
  const budget = { rows: 0 };
  const spots = new Map();
  const stageRows = [];
  const transitions = [];
  let previous = readRoster(stages[0], budget);
  stageRows.push({ id: stages[0].id, rows: previous.size });
  for (const [key, row] of previous) addSpot(spots, key, row, stages[0].id);

  for (let index = 1; index < stages.length; index += 1) {
    const stage = stages[index];
    const current = readRoster(stage, budget);
    const evidence = readEvidence(stage, budget);
    transitions.push(compare(previous, current, spots, evidence, stages[index - 1].id, stage.id, allowUnexplainedReentry));
    stageRows.push({ id: stage.id, rows: current.size });
    previous = current;
  }
  return { schemaVersion: 1, stages: stageRows, transitions, spots: [...spots.values()] };
}

/** Reconcile TSVs with the same checks as a full ledger, returning counts only. */
export function summarize(stages, options = {}) {
  return stageSummary(reconcile(stages, options));
}
