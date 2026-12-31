// The answer panel: turns a lookup result into something to read on track.
import { h, icon } from "./dom.js";

const lowerHasResponse = r => r.lowerSpeeds.some(o => o.status === "response");

const heading = r => {
  if (r.title) return r.title;
  if (r.status === "response" && r.code) return [h("span", { class: "code" }, r.code), " ", h("span", { class: "scale-name" }, r.scaleLabel)];
  const table = r.source?.table;
  return {
    response: "Written action",
    nil: `Nil ${r.scaleLabel}`,
    below: `Below the limits in ${table}`,
    notApplicable: `Not applicable in ${table}`,
    notCovered: "Not in this app",
    assess: "Needs a competent person",
  }[r.status];
};

const EXPLAIN = {
  nil: "The table lists no response for this size at this speed.",
  below: "The size is smaller than the first row of the table, so the table gives no response.",
  notApplicable: "The table marks this combination as not applicable. Check the line speed and the details you entered.",
};

/** How serious a code is, from 0 (mildest) to 3, so colour and bars agree. */
export function level(pack, scale, code) {
  const codes = pack.scales[scale]?.codes ?? [], i = codes.indexOf(code);
  return i < 0 ? 0 : Math.round((i / Math.max(1, codes.length - 1)) * 3);
}

// The scale drawn as sleepers on two rails, mildest first, with this answer's sleeper marked.
function scaleDrawing(pack, r) {
  const codes = pack.scales[r.scale]?.codes ?? [], at = codes.indexOf(r.code);
  if (at < 0) return null;
  return h("div", { class: "scale", role: "img", style: `--count:${codes.length};--at:${at}`, "aria-label": `${r.code} is ${at + 1} of ${codes.length} on the ${r.scaleLabel} scale, counting from the mildest.` },
    h("span", { class: "marker" }), codes.map((c, i) => h("span", { class: i === at ? "on" : null, "data-code": c })));
}

const fact = (label, value) => value ? h("div", { class: "fact" }, h("dt", {}, label), h("dd", {}, value)) : null;
const list = (title, items, cls) => items.length ? h("section", { class: cls }, h("h3", {}, title), h("ul", {}, items.map(t => h("li", {}, t)))) : null;
const shortCode = o => o.code === "NA" ? "N/A" : o.code ?? (o.status === "below" ? "Below limits" : "See above");

function lowerSpeeds(pack, r) {
  if (!r.lowerSpeeds.length || !(r.code || lowerHasResponse(r))) return null;
  const summary = o => {
    const parts = [o.response?.inspect && `Inspect ${o.response.inspect.toLowerCase()}`, o.response?.repair && `Repair ${o.response.repair.toLowerCase()}`].filter(Boolean);
    return parts.join(". ") || o.response?.title || (o.status === "nil" ? "No response listed" : "");
  };
  return h("section", { class: "lower" }, h("h3", {}, "At lower speeds"), h("table", {},
    h("thead", {}, h("tr", {}, ["Speed", "Code", "Response"].map(t => h("th", { scope: "col" }, t)))),
    h("tbody", {}, r.lowerSpeeds.map(o => h("tr", {}, h("th", { scope: "row" }, o.band), h("td", {}, h("span", { class: "chip", "data-level": o.status === "response" && o.code ? level(pack, r.scale, o.code) : null }, shortCode(o))), h("td", {}, summary(o)))))));
}

export function answerPanel(pack, r, asked) {
  const tone = r.status === "response" && r.code ? level(pack, r.scale, r.code) : ["notCovered", "assess"].includes(r.status) || (r.status === "response" && !r.code) || lowerHasResponse(r) ? "check" : 0;
  const s = r.source, text = r.details.length ? null : r.text ?? EXPLAIN[r.status];
  return h("section", { id: "answer", tabindex: "-1", "aria-labelledby": "answer-title" },
    h("div", { class: "answer-main" },
      h("header", { class: "context" }, h("p", { class: "asked" }, asked), h("p", { class: "trial" }, icon("caution"), "Trial: check against the document")),
      h("div", { class: "verdict", "data-level": tone },
        h("h2", { id: "answer-title" }, heading(r)),
        r.response && h("p", { class: "text" }, r.response.title),
        text && h("p", { class: "text" }, text),
        r.details.map(t => h("p", { class: "text" }, t)),
        !r.code && lowerHasResponse(r) && h("p", { class: "text" }, "The table gives no response at this speed, but it does at lower speeds, shown below."),
        r.code && scaleDrawing(pack, r)),
      list("Check first", r.warnings, "warnings"),
      (r.response || s) && h("dl", { class: "facts" }, r.response && [fact("Speed restriction", r.response.speed), fact("Inspect", r.response.inspect), fact("Repair", r.response.repair)], s && fact("Source", `${s.table}, page ${s.page}`)),
      r.response && list("Actions", r.response.actions, "actions")),
    h("div", { class: "answer-side" },
      lowerSpeeds(pack, r),
      list("Notes", r.notes, "notes"),
      s && h("section", { class: "source" }, h("h3", {}, "Source"),
        h("p", {}, `${s.number}, ${s.title}`), h("p", {}, `Revision ${s.revision}, ${s.table}, page ${s.page}`), h("p", {}, `Rule pack ${r.packIssued}`))));
}
