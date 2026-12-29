// The lookup engine: rule pack + what the inspector entered -> the answer. No screen or storage code.
import { rowMatches, expandInputs, alternatives } from "./pack.js";
import { longestCluster, worstPer20, fillClusters } from "./sleepers.js";

const rankCode = (scale, code) => ["NA", "Nil"].includes(code) ? -1 : scale.codes.indexOf(code);

export const moreSevere = (pack, scaleId, a, b) =>
  rankCode(pack.scales[scaleId], b) > rankCode(pack.scales[scaleId], a) ? b : a;

const STATUS_RANK = { below: -3, notApplicable: -2, nil: -1, notCovered: 100 };
// An expert assessment outranks every code except the most severe one.
// With equal codes, a row with its own stricter response (such as closing the track) wins.
const rankOutcome = (scale, o) => o.status === "assess" ? scale.codes.length - 1.5
  : STATUS_RANK[o.status] ?? rankCode(scale, o.code) + (o.row?.response ? 0.25 : 0);

function checkInputs(pack, defect, values, band) {
  const errors = {}, either = defect.requireAny ?? [];
  if (defect.usesBand && !pack.bands.includes(band)) errors.band = "Choose the line speed.";
  for (const i of defect.inputs) {
    const v = values[i.id], blank = v === undefined || v === null || v === "";
    if (blank) {
      if (i.type !== "check" && !i.optional) errors[i.id] = i.type === "number" ? `Enter ${i.label.toLowerCase()}.` : `Choose ${i.label.toLowerCase()}.`;
    } else if (i.type === "number") {
      if (typeof v !== "number" || !Number.isFinite(v)) errors[i.id] = "Enter a number.";
      else if (v < i.min || v > i.max) errors[i.id] = `Expected ${i.min} to ${i.max}${i.unit ? " " + i.unit : ""}. Check the measurement.`;
    } else if (i.type === "sleepers") {
      if (!Array.isArray(v) || !v.length) errors[i.id] = "Tap the sleepers.";
    } else if (i.type === "choice" && !i.options.some(o => o.id === v)) errors[i.id] = `Choose ${i.label.toLowerCase()}.`;
  }
  const given = id => values[id] !== undefined && values[id] !== null && values[id] !== "";
  if (either.length && !either.some(given))
    for (const id of either) errors[id] ??= "Enter at least one of these sizes.";
  return errors;
}

function matchValues(defect, values, joined = true) {
  const out = {};
  for (const i of defect.inputs) {
    const v = values[i.id];
    if (i.type === "sleepers") Object.assign(out, { consecutive: longestCluster(v), per20: worstPer20(joined ? fillClusters(v) : v) });
    else out[i.id] = i.type === "check" ? v === true : v === null || v === "" ? undefined : v;
  }
  return out;
}

const roundNumbers = (defect, values) => {
  const numeric = new Set(expandInputs(defect).filter(i => i.type === "number").map(i => i.id));
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, numeric.has(k) && v !== undefined ? Math.round(v) : v]));
};

function outcome(defect, values, band) {
  const row = defect.rows.find(r => rowMatches(r, values));
  if (!row) return { status: "below", code: null, row: null };
  if (row.notCovered) return { status: "notCovered", code: null, row };
  if (row.assess) return { status: "assess", code: null, row };
  if (!row.codes) return { status: "response", code: null, row };
  const code = row.codes[band] ?? row.codes["*"];
  return { status: code === "NA" ? "notApplicable" : code === "Nil" ? "nil" : "response", code, row };
}

function worstOutcome(pack, defect, values, band) {
  const either = alternatives(defect), versions = [];
  if (defect.rounding !== "nearest") versions.push(values);
  if (defect.rounding !== "none") versions.push(roundNumbers(defect, values));
  const views = versions.flatMap(v => !either ? [v] : either.filter(id => v[id] !== undefined)
    .map(id => Object.fromEntries(Object.entries(v).filter(([k]) => k === id || !either.includes(k)))));
  const scale = pack.scales[defect.scale];
  return views.map(v => outcome(defect, v, band)).reduce((a, b) => rankOutcome(scale, b) > rankOutcome(scale, a) ? b : a);
}

function describe(pack, defect, code, values) {
  const found = pack.scales[defect.scale].responses[code];
  if (!found) return null;
  const speed = typeof found.speed === "object" ? found.speed.values[values[found.speed.input]] ?? "" : found.speed;
  return { ...found, speed };
}

function applyBump(pack, toggle, result, values, scale) {
  if (toggle.from && rankCode(pack.scales[result.scale], result.code) < rankCode(pack.scales[result.scale], toggle.from)) return;
  result.warnings.push(toggle.text);
  const { codes } = pack.scales[result.scale], next = codes[codes.indexOf(result.code) + 1];
  if (!result.code || !next) return;
  result.code = next;
  result.response = describe(pack, { scale }, next, values);
}

// Repeated defects: the text applies from a fraction of the smallest size that gives the named code.
function applyCyclic(toggle, defect, band, values, result) {
  const row = defect.rows.find(r => (r.codes?.[band] ?? r.codes?.["*"]) === toggle.code);
  const limit = row?.when.find(c => c.input === toggle.input && c.op.startsWith("gt"))?.value;
  if (limit !== undefined && values[toggle.input] >= toggle.fraction * limit - 1e-9) result.warnings.push(toggle.text);
}

// When several sizes were entered and each has its own written result, list them all.
function eachSize(pack, defect, values, band) {
  const given = (defect.requireAny ?? []).filter(id => values[id] !== undefined);
  if (given.length < 2) return [];
  const texts = given.map(id => {
    const only = Object.fromEntries(Object.entries(values).filter(([k]) => k === id || !given.includes(k)));
    const { row } = worstOutcome(pack, defect, only, band);
    return row?.text ?? row?.notCovered;
  });
  return texts.every(Boolean) ? texts : [];
}

const severity = (pack, r) => rankOutcome(pack.scales[r.scale], r);

export function lookup(pack, query) {
  const { gauge, band, defectId, values = {}, toggles = {} } = query;
  const result = { status: "needInput", code: null, scale: null, scaleLabel: null, response: null, text: null, title: null, details: [],
    errors: {}, lowerSpeeds: [], notes: [], warnings: [], source: null, packIssued: pack.issued };
  const track = pack.gauges.find(g => g.id === gauge), defect = pack.defects.find(d => d.id === defectId);
  if (!track) return { ...result, errors: { gauge: "Choose the track." } };
  if (track.notCovered) return { ...result, status: "notCovered", text: track.notCovered.text };
  if (!defect) return { ...result, errors: { defect: "Choose the defect." } };

  const { doc, table, page } = defect.source, { number, title, revision } = pack.documents[doc];
  Object.assign(result, { scale: defect.scale, scaleLabel: pack.scales[defect.scale].label,
    notes: [...defect.notes], source: { number, title, revision, table, page } });
  result.errors = checkInputs(pack, defect, values, band);
  if (Object.keys(result.errors).length) return result;

  const usable = matchValues(defect, values);
  const best = worstOutcome(pack, defect, usable, band);
  const next = best.row?.lookup;
  if (next) {
    const over = Number((values[next.input] - next.subtract).toFixed(6));
    const other = lookup(pack, { ...query, defectId: next.defect, values: { size: over }, toggles: {} });
    return { ...other, warnings: [next.text, ...other.warnings] };
  }
  Object.assign(result, { title: best.row?.title ?? null, details: eachSize(pack, defect, usable, band), status: best.status, code: best.status === "response" ? best.code : null,
    text: best.row?.text ?? best.row?.assess ?? best.row?.notCovered ?? null });
  const on = (defect.toggles ?? []).filter(t => toggles[t.id]);
  const meaning = on.find(t => t.responses)?.responses ?? defect.scale;
  result.response = describe(pack, { scale: meaning }, result.code, values);
  result.notes.unshift(...(best.row?.notes ?? []));
  if (result.response) Object.assign(result.response, best.row.response);
  if (track.warning) result.warnings.push(track.warning);
  for (const extra of [best.row?.gap, best.row?.warning]) if (extra) result.warnings.push(extra);

  const pattern = defect.inputs.find(i => i.type === "sleepers");
  if (pattern?.joinedText && worstOutcome(pack, defect, matchValues(defect, values, false), band).code !== best.code) result.warnings.push(pattern.joinedText);

  if (defect.usesBand) result.lowerSpeeds = pack.bands.slice(0, pack.bands.indexOf(band)).reverse().map(b => {
    const o = worstOutcome(pack, defect, usable, b);
    return { band: b, status: o.status, code: o.code, response: describe(pack, defect, o.code, values) };
  });

  for (const t of on.filter(t => t.effect === "cyclic")) applyCyclic(t, defect, band, usable, result);
  for (const t of on.filter(t => t.effect === "bump")) applyBump(pack, t, result, values, meaning);
  const change = on.find(t => t.effect === "switchTo");
  if (change) {
    const other = lookup(pack, { ...query, defectId: change.target });
    if (severity(pack, other) >= severity(pack, result)) return other;
  }
  return result;
}
