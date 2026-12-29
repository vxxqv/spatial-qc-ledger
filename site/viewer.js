"use strict";

const MAX_BYTES = 32 * 1024 * 1024;
const PAGE_SIZE = 20;
const labels = { exit: "Exit", reentry: "Reentry", late_entry: "Late entry" };
const transitionFilters = new Set(["transition", "transition-unknown"]);
const metrics = [
  ["retained", "Retained"],
  ["exited", "Exited"],
  ["reentered", "Reentered"],
  ["lateEntries", "Late entries"],
];
const number = new Intl.NumberFormat("en");
const el = (id) => document.getElementById(id);
let active;
let pageIndex = 0;
let loadVersion = 0;

function make(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function readText(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 4096) {
    throw new Error("A report field is missing or has invalid text.");
  }
  return value;
}

function readCount(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("The report contains an invalid count.");
  }
  return value;
}

function readEvent(event, stageIds) {
  if (!event || !Object.hasOwn(labels, event.kind) || !stageIds.has(event.from) || !stageIds.has(event.to)) {
    throw new Error("A spot event is missing its type or stage references.");
  }
  return {
    kind: event.kind,
    from: event.from,
    to: event.to,
    reason: event.reason == null ? null : readText(event.reason),
    evidenceRow: event.evidenceRow == null ? null : readCount(event.evidenceRow),
  };
}

function hasMissingEvidence(event) {
  return event.kind !== "late_entry" && event.reason === null;
}

function readReport(text) {
  let raw;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/u, ""));
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  if (raw?.schemaVersion !== 1 || !Array.isArray(raw.stages) || !raw.stages.length ||
      !Array.isArray(raw.transitions) || !Array.isArray(raw.spots)) {
    throw new Error("Expected a Spatial QC Ledger version 1 report.");
  }
  const stages = raw.stages.map((stage) => ({ id: readText(stage?.id), rows: readCount(stage?.rows) }));
  const stageIds = new Set(stages.map((stage) => stage.id));
  if (stageIds.size !== stages.length || raw.transitions.length !== stages.length - 1) {
    throw new Error("Stages and transitions do not form a consecutive ledger.");
  }
  const transitions = raw.transitions.map((transition, index) => {
    if (transition?.from !== stages[index].id || transition?.to !== stages[index + 1].id) {
      throw new Error("A transition does not match consecutive stages.");
    }
    const { retained, exited, reentered, lateEntries, unknownExits, unknownReentries } = transition;
    if (retained + exited !== stages[index].rows ||
        retained + reentered + lateEntries !== stages[index + 1].rows ||
        unknownExits > exited || unknownReentries > reentered) {
      throw new Error("Transition totals and evidence must balance with stage counts.");
    }
    return {
      from: transition.from,
      to: transition.to,
      values: metrics.map(([key, label]) => [label, readCount(transition[key])]),
      unknownExits: readCount(transition.unknownExits),
      unknownReentries: readCount(transition.unknownReentries),
    };
  });
  const spots = raw.spots.map((spot) => {
    if (!stageIds.has(spot?.firstStage) || !Array.isArray(spot.events)) {
      throw new Error("A spot is missing its first observed stage or event list.");
    }
    const sample = readText(spot.sampleId);
    const id = readText(spot.spotId);
    const events = spot.events.map((event) => readEvent(event, stageIds));
    return {
      sample, id, firstStage: spot.firstStage,
      firstExit: spot.firstExit == null ? null : readEvent(spot.firstExit, stageIds),
      events,
      missingEvidence: events.some(hasMissingEvidence),
      search: [sample.toLowerCase(), id.toLowerCase()],
    };
  });
  const provenance = [];
  if (raw.sourceManifestSha256) provenance.push(["Manifest SHA-256", readText(raw.sourceManifestSha256)]);
  if (Array.isArray(raw.sourceFiles)) {
    for (const entry of raw.sourceFiles) {
      if (!stageIds.has(entry?.stageId)) throw new Error("A source fingerprint refers to an unknown stage.");
      provenance.push([`${entry.stageId} roster`, readText(entry.rosterSha256)]);
      if (entry.evidenceSha256) provenance.push([`${entry.stageId} evidence`, readText(entry.evidenceSha256)]);
    }
  }
  return { stages, transitions, spots, provenance };
}

function transitionLabel({ from, to }) {
  return `${from} → ${to}`;
}

function transitionSelected() {
  return active?.transitions[Number(el("transition-select").value)];
}

function renderTransition() {
  const transition = transitionSelected();
  if (!transition) return;
  el("transition-path").textContent = transitionLabel(transition);
  const items = transition.values.map(([label, count]) => {
    const block = make("div");
    block.append(make("dt", label), make("dd", number.format(count)));
    return block;
  });
  el("transition-metrics").replaceChildren(...items);
  const [[, kept], [, lost], [, returned], [, added]] = transition.values;
  const previous = kept + lost;
  const change = returned + added - lost;
  const retained = previous ? `${number.format(kept)} of ${number.format(previous)} retained` : "Empty preceding stage";
  el("balance-summary").textContent = `${retained} · Net change ${change > 0 ? "+" : ""}${number.format(change)}`;
  const unknown = el("unknown-summary");
  const missing = transition.unknownExits || transition.unknownReentries;
  unknown.toggleAttribute("data-missing", Boolean(missing));
  const exitUnit = transition.unknownExits === 1 ? "exit" : "exits";
  const reentryUnit = transition.unknownReentries === 1 ? "reentry" : "reentries";
  unknown.textContent = `Unknown reasons · ${number.format(transition.unknownExits)} ${exitUnit}, ${number.format(transition.unknownReentries)} ${reentryUnit}`;
  el("show-transition-spots").disabled = transition.values.slice(1).every(([, count]) => count === 0);
  el("show-transition-unknown").disabled = !missing;
}

function renderSpot(spot) {
  const card = make("details", "", "spot");
  const summary = make("summary");
  const key = make("span", spot.id, "spot-name");
  key.append(make("span", spot.sample));
  const first = make("span", "", "spot-meta");
  first.append(make("b", "First observed"), make("span", spot.firstStage));
  const exit = make("span", "", "spot-meta");
  const exitClass = spot.firstExit?.reason === null ? "missing" : "";
  exit.append(make("b", "First exit"), make("span", spot.firstExit ? spot.firstExit.to : "No recorded exit", exitClass));
  const count = spot.events.length;
  const eventCount = `${number.format(count)} ${count === 1 ? "event" : "events"}`;
  summary.append(key, first, exit, make("span", eventCount, "event-total"));
  card.append(summary);
  const body = make("ol", "", "spot-events");
  if (!count) body.append(make("li", "No transition events were recorded for this pair.", "no-events"));
  for (const event of spot.events) {
    const node = make("li", "", "event");
    const missing = hasMissingEvidence(event);
    node.toggleAttribute("data-missing", missing);
    node.append(make("h4", `${labels[event.kind]} · ${transitionLabel(event)}`));
    if (event.reason) node.append(make("p", event.reason));
    if (missing) node.append(make("p", "Reason unknown"));
    if (event.evidenceRow !== null) node.append(make("p", `Evidence TSV line ${number.format(event.evidenceRow)}`, "mono"));
    body.append(node);
  }
  card.append(body);
  return card;
}

function filterHistories(spots, mode, search, transition) {
  return spots.filter((spot) => {
    if (search && !spot.search.some((key) => key.includes(search))) return false;
    if (mode === "exited") return spot.firstExit !== null;
    if (mode === "unknown") return spot.missingEvidence;
    if (transitionFilters.has(mode)) {
      return transition && spot.events.some((event) =>
        event.from === transition.from && event.to === transition.to &&
        (mode !== "transition-unknown" || hasMissingEvidence(event)));
    }
    return true;
  });
}

function renderHistories() {
  if (!active) return;
  const mode = el("event-filter").value;
  const search = el("spot-search").value.trim().toLowerCase();
  const transition = transitionSelected();
  const instruction = el("history-instruction");
  if (transitionFilters.has(mode) && transition) {
    const scope = mode === "transition-unknown" ? "Missing evidence" : "Affected pairs";
    instruction.textContent = `${scope} in ${transitionLabel(transition)}. Select a pair to open its recorded events.`;
  } else if (mode === "unknown") {
    instruction.textContent = "Missing evidence across all transitions. Select a pair to open its recorded events.";
  } else {
    instruction.textContent = "Select a pair to open its recorded events.";
  }
  const filtered = filterHistories(active.spots, mode, search, transition);
  const offset = pageIndex * PAGE_SIZE;
  const page = filtered.slice(offset, offset + PAGE_SIZE);
  el("history-list").replaceChildren(...page.map(renderSpot));
  el("empty-histories").hidden = filtered.length > 0;
  el("visible-range").textContent = page.length
    ? `Showing ${number.format(offset + 1)}–${number.format(offset + page.length)} of ${number.format(filtered.length)} pairs`
    : "0 matching pairs";
  el("previous").disabled = pageIndex === 0;
  el("next").disabled = offset + PAGE_SIZE >= filtered.length;
}

function showReport(report, name) {
  active = report;
  el("source-name").textContent = name;
  const stages = report.stages.map(({ id, rows }) => {
    const item = make("li");
    const name = make("span", id, "stage-name");
    const count = make("span", "", "stage-count");
    const suffix = rows === 1 ? " pair" : " pairs";
    count.append(make("strong", number.format(rows)), document.createTextNode(suffix));
    item.append(name, count);
    return item;
  });
  el("stage-list").replaceChildren(...stages);
  const choices = report.transitions.map((transition, index) => {
    const option = make("option", transition.to);
    option.value = String(index);
    return option;
  });
  el("transition-select").replaceChildren(...choices);
  el("transition-panel").hidden = choices.length === 0;
  el("transition-filter").hidden = choices.length === 0;
  el("transition-unknown-filter").hidden = choices.length === 0;
  el("event-filter").value = "all";
  el("spot-search").value = "";
  el("report").hidden = false;
  el("empty").hidden = true;
  pageIndex = 0;
  renderTransition();
  renderHistories();
  el("provenance").hidden = report.provenance.length === 0;
  el("provenance").open = false;
  el("source-fingerprints").replaceChildren(...report.provenance.flatMap(([label, hash]) => [make("dt", label), make("dd", hash)]));
}

function setNotice(text, error = false) {
  const notice = el("notice");
  notice.textContent = text;
  notice.toggleAttribute("data-error", error);
}

el("open-ledger").addEventListener("click", () => el("ledger-file").click());
el("ledger-file").addEventListener("change", async (event) => {
  const input = event.currentTarget;
  const [file] = input.files;
  input.value = "";
  if (!file) return;
  const request = ++loadVersion;
  setNotice("");
  try {
    if (file.size > MAX_BYTES) throw new Error("Choose a JSON report up to 32 MiB.");
    const report = readReport(await file.text());
    if (request === loadVersion) showReport(report, `Local ledger · ${file.name}`);
  } catch (error) {
    if (request === loadVersion) setNotice(error.message, true);
  }
});

async function loadExample(initial = false) {
  const request = ++loadVersion;
  el("open-example").disabled = true;
  setNotice("");
  try {
    const response = await fetch("./examples/ledger.json", { credentials: "omit" });
    if (!response.ok) throw new Error("Example unavailable");
    const report = readReport(await response.text());
    if (request === loadVersion) showReport(report, "Worked example · synthetic stage exports");
  } catch {
    if (request === loadVersion && !initial) setNotice("The worked example is unavailable. Open a local ledger to continue.", true);
  } finally {
    el("open-example").disabled = false;
  }
}

function resetHistory() {
  pageIndex = 0;
  renderHistories();
}

function showSelectedTransition(mode) {
  el("event-filter").value = mode;
  el("spot-search").value = "";
  resetHistory();
  el("history-title").focus();
}

el("open-example").addEventListener("click", () => loadExample());
el("transition-select").addEventListener("change", () => {
  renderTransition();
  if (transitionFilters.has(el("event-filter").value)) resetHistory();
});
el("show-transition-spots").addEventListener("click", () => showSelectedTransition("transition"));
el("show-transition-unknown").addEventListener("click", () => showSelectedTransition("transition-unknown"));
el("spot-search").addEventListener("input", resetHistory);
el("event-filter").addEventListener("change", resetHistory);
el("previous").addEventListener("click", () => { pageIndex -= 1; renderHistories(); });
el("next").addEventListener("click", () => { pageIndex += 1; renderHistories(); });
if (["http:", "https:"].includes(location.protocol)) loadExample(true);
