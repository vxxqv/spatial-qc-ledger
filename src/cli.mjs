#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync, readSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { parseArgs, TextDecoder } from 'node:util';
import { stageSummary } from './summary.mjs';
import { summaryTsv } from './summary-tsv.mjs';
import { reconcile } from './ledger.mjs';

const manifestLimit = 128 * 1024;
const inputLimit = 64 * 1024 * 1024;
const reportLimit = 32 * 1024 * 1024;
const format = 'spatial-qc-ledger/manifest-v1';
const dec = new TextDecoder('utf-8', { fatal: true });

function hash(data) {
  return createHash('sha256').update(data).digest('hex');
}

function readLocal(path, limit) {
  const file = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const status = fstatSync(file);
    if (!status.isFile() || status.size > limit) {
      throw new Error(`${basename(path)} must be a regular file of at most ${limit} bytes`);
    }
    const data = Buffer.alloc(status.size);
    let offset = 0;
    while (offset < data.length) {
      const n = readSync(file, data, offset, data.length - offset, null);
      if (n === 0) throw new Error(`${basename(path)} changed while reading`);
      offset += n;
    }
    if (readSync(file, Buffer.alloc(1), 0, 1, null) !== 0) {
      throw new Error(`${basename(path)} changed while reading`);
    }
    return data;
  } finally {
    closeSync(file);
  }
}

function text(data, filename) {
  try {
    return dec.decode(data);
  } catch {
    throw new Error(`${basename(filename)} is not valid UTF-8`);
  }
}

function inputPath(folder, field) {
  if (typeof field !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}\.tsv$/u.test(field)) {
    throw new Error('source entries must be local .tsv filenames in the manifest directory');
  }
  const destination = realpathSync(resolve(folder, field));
  const rel = relative(folder, destination);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`${field} resolves outside the manifest directory`);
  }
  return destination;
}

function hasOnly(value, fields) {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every((key) => fields.includes(key));
}

function parseManifest(source) {
  const manifest = JSON.parse(source);
  const objects = [];
  // JSON.parse validates the grammar. On that valid text, only a string
  // followed by a colon is a member name, and quoted braces are inert.
  const tokens = /[{}]|("(?:[^"\\]|\\.)*")(?:[ \t\r\n]*(:))?/gsu;
  for (const match of source.matchAll(tokens)) {
    const [token, name, colon] = match;
    if (token === '{') {
      objects.push(new Set());
    } else if (token === '}') {
      objects.pop();
    } else if (colon) {
      const property = JSON.parse(name);
      const names = objects.at(-1);
      if (names.has(property)) {
        const line = source.slice(0, match.index).split(/\r\n|\r|\n/u).length;
        throw new Error(`duplicate manifest property ${JSON.stringify(property)} at line ${line}`);
      }
      names.add(property);
    }
  }
  return manifest;
}

export function buildReport(manifestPath) {
  const absolute = realpathSync(manifestPath);
  const raw = readLocal(absolute, manifestLimit);
  const manifest = parseManifest(text(raw, absolute));
  if (!hasOnly(manifest, ['format', 'stages', 'allowUnexplainedReentry']) || manifest.format !== format
      || !Array.isArray(manifest.stages) || manifest.stages.length < 2 || manifest.stages.length > 16) {
    throw new Error(`expected a ${format} manifest with 2–16 stages`);
  }
  if (manifest.allowUnexplainedReentry !== undefined && typeof manifest.allowUnexplainedReentry !== 'boolean') {
    throw new Error('allowUnexplainedReentry must be boolean');
  }
  const folder = dirname(absolute);
  let remaining = inputLimit;
  function load(field) {
    const path = inputPath(folder, field);
    const data = readLocal(path, remaining);
    remaining -= data.length;
    return { data: text(data, path), sha256: hash(data) };
  }
  const sourceFiles = [];
  const inputs = manifest.stages.map((stage) => {
    if (!hasOnly(stage, ['id', 'roster', 'evidence']) || typeof stage.id !== 'string') {
      throw new Error('each manifest stage needs an id and roster; incoming evidence is optional');
    }
    const roster = load(stage.roster);
    const definition = { id: stage.id, tsv: roster.data };
    const evidence = { stageId: stage.id, rosterSha256: roster.sha256 };
    if (stage.evidence !== undefined) {
      const supplied = load(stage.evidence);
      definition.evidenceTsv = supplied.data;
      evidence.evidenceSha256 = supplied.sha256;
    }
    sourceFiles.push(evidence);
    return definition;
  });
  const core = reconcile(inputs, { allowUnexplainedReentry: manifest.allowUnexplainedReentry ?? false });
  return { ...core, sourceManifestSha256: hash(raw), sourceFiles };
}

function encode(value) {
  const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf-8');
  if (bytes.length > reportLimit) throw new Error('receipt exceeds 32 MiB; audit a smaller cohort');
  return bytes;
}

function writeFresh(path, data) {
  const file = openSync(path, 'wx', 0o600);
  try {
    try {
      writeFileSync(file, data);
    } finally {
      closeSync(file);
    }
  } catch (error) {
    unlinkSync(path);
    throw error;
  }
}

const usage = `Usage: spatial-qc-ledger audit --manifest pipeline.json [--output ledger.json] [--fail-on-unknown]
       spatial-qc-ledger summary --manifest pipeline.json [--format json|tsv] [--output FILE] [--fail-on-unknown]
       spatial-qc-ledger verify --manifest pipeline.json --report ledger.json
       spatial-qc-ledger --version

Compare observed spatial spot rosters from explicitly ordered local stages.`;

export function run(args, stdout = process.stdout, stderr = process.stderr) {
  try {
    const [command, ...rest] = args;
    if (!command || command === '--help' || command === '-h' || rest.includes('--help')) {
      stdout.write(`${usage}\n`);
      return command ? 0 : 2;
    }
    if (command === '--version' && rest.length === 0) {
      const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
      stdout.write(`spatial-qc-ledger ${version}\n`);
      return 0;
    }
    const options = { manifest: { type: 'string' } };
    if (command === 'audit' || command === 'summary') Object.assign(options, { output: { type: 'string' }, 'fail-on-unknown': { type: 'boolean' } });
    else if (command === 'verify') options.report = { type: 'string' };
    else throw new Error(`unknown command ${command}`);
    if (command === 'summary') options.format = { type: 'string', default: 'json' };
    const { values } = parseArgs({ args: rest, options, strict: true });
    if (!values.manifest) throw new Error('provide --manifest');
    if (command === 'verify' && !values.report) throw new Error('provide --report');
    if (command === 'summary' && !['json', 'tsv'].includes(values.format)) {
      throw new Error('summary format must be json or tsv');
    }
    const ledger = buildReport(values.manifest);
    const report = command === 'summary' ? stageSummary(ledger) : ledger;
    const data = values.format === 'tsv' ? Buffer.from(summaryTsv(report)) : encode(report);
    if (command === 'verify') {
      if (!readLocal(values.report, reportLimit).equals(data)) {
        throw new Error('saved receipt differs from the ledger reproduced from these inputs');
      }
      stdout.write(`Verified ${ledger.spots.length} sample and spot histories.\n`);
      return 0;
    }
    if (values.output) writeFresh(values.output, data);
    else stdout.write(data);
    const hasUnknown = ledger.transitions.some((transition) => transition.unknownExits || transition.unknownReentries);
    return values['fail-on-unknown'] && hasUnknown ? 1 : 0;
  } catch (error) {
    stderr.write(`spatial-qc-ledger: ${error.message}\n`);
    return 2;
  }
}
