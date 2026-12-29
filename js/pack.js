// Rule pack helpers: how rows match inputs, and whether a pack is safe to load.

const TESTS = {
  lt: (a, b) => a < b, lte: (a, b) => a <= b, gt: (a, b) => a > b, gte: (a, b) => a >= b, eq: (a, b) => a === b,
};

export const rowMatches = (row, values) =>
  row.when.every(c => values[c.input] !== undefined && TESTS[c.op](values[c.input], c.value));

// A sleepers input is looked up as two whole numbers worked out from the pattern.
export const expandInputs = defect => defect.inputs.flatMap(i => i.type !== "sleepers" ? [i] : [
  { id: "consecutive", type: "number", integer: true, min: 0, max: 60, optional: true },
  { id: "per20", type: "number", integer: true, min: 0, max: 20, optional: true },
]);

// Sizes that are looked up one at a time, keeping the most severe answer.
export const alternatives = defect =>
  defect.inputs.some(i => i.type === "sleepers") ? ["consecutive", "per20"] : defect.requireAny ?? null;

const TARGET_SIZE = "size"; // the one input a row can fill in when it hands over to another defect
const STEP = 1e-6;

function samplePoints(input, defect) {
  if (input.type === "check") return [false, true];
  if (input.type === "choice") return input.options.map(o => o.id);
  const limits = [...new Set(defect.rows.flatMap(r => r.when).filter(c => c.input === input.id).map(c => c.value))];
  const whole = input.integer || defect.rounding === "nearest";
  const points = [input.min, input.max, ...limits.flatMap(v => whole ? [v - 1, v, v + 1] : [v - STEP, v, v + STEP])];
  return [...new Set(points)].filter(v => v >= input.min && v <= input.max).sort((a, b) => a - b);
}

function checkCoverage(defect) {
  const errors = new Set(), all = expandInputs(defect), either = alternatives(defect);
  for (const active of either ?? [null]) {
    const inputs = all.filter(i => (!either?.includes(i.id) || i.id === active)
      && defect.rows.some(r => r.when.some(c => c.input === i.id)));
    const axes = inputs.map(i => samplePoints(i, defect));
    const at = index => Object.fromEntries(inputs.map((i, k) => [i.id, axes[k][index[k]]]));
    const hits = index => defect.rows.filter(r => rowMatches(r, at(index))).length;
    const visit = index => {
      if (index.length < axes.length) return axes[index.length].forEach((_, n) => visit([...index, n]));
      const count = hits(index), where = JSON.stringify(at(index));
      if (count > 1) errors.add(`${defect.id}: rows overlap at ${where}`);
      if (count) return;
      // No row is fine only when the value is milder than every row, so something more severe must match.
      const milder = inputs.some((input, k) => {
        if (input.type !== "number") return false;
        const down = input.worse === "low";
        const line = axes[k].map((_, n) => hits(index.with(k, n)));
        const [mild, severe] = down ? [line.slice(index[k] + 1), line.slice(0, index[k])]
                                    : [line.slice(0, index[k]), line.slice(index[k] + 1)];
        return !mild.some(Boolean) && severe.some(Boolean);
      });
      if (!milder) errors.add(`${defect.id}: hole between rows at ${where}`);
    };
    visit([]);
  }
  return [...errors];
}

function checkDefect(defect, pack) {
  const errors = [], say = text => errors.push(`${defect.id}: ${text}`);
  const scale = pack.scales[defect.scale];
  if (!scale) say(`unknown scale ${defect.scale}`);
  for (const key of ["doc", "table", "page"]) if (!defect.source?.[key]) say(`source has no ${key}`);
  if (defect.source?.doc && !pack.documents[defect.source.doc]) say(`unknown document ${defect.source.doc}`);
  const ids = expandInputs(defect).map(i => i.id);
  for (const i of defect.inputs) if (i.type === "number" && !(i.min < i.max)) say(`${i.id} has no range`);
  for (const row of defect.rows) {
    for (const c of row.when) if (!ids.includes(c.input) || !TESTS[c.op]) say(`bad condition on ${c.input}`);
    if (!row.codes && !row.text && !row.assess && !row.notCovered && !row.lookup) say("a row has no answer");
    if (row.lookup) {
      const { defect: id, input, subtract, text } = row.lookup, target = pack.defects.find(d => d.id === id);
      if (!target || typeof subtract !== "number" || !text || target.usesBand !== defect.usesBand || target.rows.some(r => r.lookup)
        || !ids.includes(input) || target.inputs.some(i => i.id !== TARGET_SIZE && !i.optional)) say(`cannot hand over to ${id}`);
    }
    if (!row.codes) continue;
    if (!("*" in row.codes)) for (const b of pack.bands) if (!(b in row.codes)) say(`a row has no code for ${b}`);
    for (const code of Object.values(row.codes))
      if (!["Nil", "NA"].includes(code) && !scale?.codes.includes(code)) say(`unknown code ${code}`);
  }
  for (const t of defect.toggles ?? []) {
    if (!["bump", "switchTo", "cyclic"].includes(t.effect)) say(`unknown rule ${t.effect}`);
    if (t.responses && scale?.codes.some(code => !pack.scales[t.responses]?.responses[code])) say(`${t.id} has no meaning for every code`);
    if (t.effect !== "switchTo") continue;
    const target = pack.defects.find(d => d.id === t.target);
    if (!target) { say(`switches to missing defect ${t.target}`); continue; }
    if (target.scale !== defect.scale) say(`switches to ${t.target}, which uses another scale`);
    if (target.toggles?.some(x => x.effect === "switchTo")) say(`switches to ${t.target}, which switches again`);
    for (const i of target.inputs)
      if (i.type !== "check" && !ids.includes(i.id)) say(`switches to ${t.target}, which also needs ${i.id}`);
  }
  return errors.length ? errors : checkCoverage(defect);
}

/** Returns a list of problems. An empty list means the pack can be used. */
export function validatePack(pack) {
  try {
    if (pack?.packVersion !== 1) return ["This is not a rule pack this app can read."];
    const errors = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pack.issued)) errors.push("The pack has no issue date.");
    for (const [id, s] of Object.entries(pack.scales))
      for (const code of s.codes) if (!s.responses[code]?.title) errors.push(`${id}: no meaning for ${code}`);
    const ids = pack.defects.map(d => d.id);
    if (!ids.length || new Set(ids).size !== ids.length) errors.push("Defects are missing or repeated.");
    if (!pack.gauges.length) errors.push("The pack has no track types.");
    return errors.concat(pack.defects.flatMap(d => checkDefect(d, pack)));
  } catch {
    return ["This rule pack is damaged."];
  }
}
