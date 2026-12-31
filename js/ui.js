// The screens: what the inspector enters, and the settings.
import { h, icon } from "./dom.js";
import { lookup } from "./engine.js";
import { answerPanel } from "./answer.js";
import { readLocation, describeLocation } from "./location.js";
import { readPackFile, savePack, isOlder, askToPersist } from "./store.js";

export const APP_VERSION = "2";
const PREFS = "track-inspector-prefs";
const readPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) ?? {}; } catch { return {}; } };
const writePrefs = prefs => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* the app works without them */ } };

/** Reads what was typed. Returns null unless it is clearly one number. "1,094" is unclear, so it is refused. */
export function parseNumber(text) {
  const t = String(text).trim();
  if (!/^-?(\d+([.,]\d*)?|[.,]\d+)$/.test(t) || /^-?[1-9]\d*,\d{3}$/.test(t)) return null;
  return Number(t.replace(",", "."));
}

// The PC layout: entry on the left, answer beside it. Must match the width rule in styles.css.
const WIDE = "(min-width: 900px) and (min-height: 600px)";
const isWide = () => matchMedia(WIDE).matches;

const segmented = (options, chosen, onPick, cls = "") => h("div", { class: `segmented ${cls}` },
  options.map(o => h("button", { type: "button", "aria-pressed": String(o.id === chosen), onclick: () => onPick(o.id) }, h("span", {}, o.label))));

const field = (label, control, { help, error, id } = {}) => h("div", { class: "field", role: "group", "aria-label": label },
  h("div", { class: "label" }, id ? h("label", { for: id }, label) : label), control, help && h("p", { class: "help" }, help), error && h("p", { class: "error", role: "alert" }, error));

// Says whether the app is stored on the phone yet. offline is a promise of true or false.
function offlineStatus(offline, hideWhenReady = false) {
  if (!offline) return null;
  const line = h("p", { class: "offline", role: "status" }, "Storing the app on this device. Keep signal until this is done.");
  offline.then(ready => {
    line.textContent = ready ? "Ready to use offline." : "Not stored on this device yet. The app will not open without signal. Close it and open it again where you have good signal.";
    line.hidden = ready && hideWhenReady;
  });
  return line;
}

export function startApp(root, options) {
  const { pack, onLookup = () => {}, geolocation, needsInstall = false, offline } = options;
  if (!pack) return loadScreen(root, options);
  const saved = readPrefs();
  const state = {
    gauge: pack.gauges.some(g => g.id === saved.gauge) ? saved.gauge : null,
    band: pack.bands.includes(saved.band) ? saved.band : null,
    defectId: null, text: {}, values: {}, toggles: {}, errors: {}, result: null,
  };
  let recent = (saved.recent ?? []).filter(id => pack.defects.some(d => d.id === id));
  const remember = () => writePrefs({ gauge: state.gauge, band: state.band, recent });
  const defect = () => pack.defects.find(d => d.id === state.defectId);
  const track = () => pack.gauges.find(g => g.id === state.gauge);

  const place = h("div", { class: "form place" }), form = h("div", { class: "form found" }), entry = [place, form], out = h("div", { class: "out", "aria-live": "polite" });
  const action = h("button", { type: "button", id: "get-response", class: "primary", onclick: () => state.result ? goToDetails() : ask() });
  const picker = h("dialog", { class: "sheet", "aria-label": "Choose the defect" }), settings = h("dialog", { class: "sheet small", "aria-label": "Settings" });

  function goToDetails() {
    if (!isWide()) return window.scrollTo({ top: 0, behavior: "smooth" });
    const size = form.querySelector(".number input");
    (size ?? form.querySelector("#defect-button") ?? place.querySelector("button")).focus(); size?.select();
  }

  function clearAnswer() { state.result = null; out.replaceChildren(); action.textContent = "Get response"; }
  function change(patch, redraw = true) { Object.assign(state, patch); state.errors = {}; clearAnswer(); remember(); if (redraw) draw(); else entry.forEach(p => p.querySelectorAll(".error").forEach(e => e.remove())); }

  function sleepers(input) {
    const pattern = state.values[input.id] ??= Array(20).fill(false);
    const tiles = pattern.map((bad, i) => h("button", { type: "button", class: "sleeper", "aria-pressed": String(bad), "aria-label": `Sleeper ${i + 1}, ineffective`, onclick: e => {
      pattern[i] = !pattern[i]; e.currentTarget.setAttribute("aria-pressed", String(pattern[i])); change({}, false);
    } }, String(i + 1)));
    return h("div", {}, h("div", { class: "sleepers" }, tiles),
      pattern.length < 60 && h("button", { type: "button", class: "quiet", onclick: () => { pattern.push(...Array(10).fill(false)); change({}); } }, "Add 10 sleepers"));
  }

  function inputField(input) {
    const error = state.errors[input.id], set = v => { state.values[input.id] = v; };
    if (input.type === "sleepers") return field(input.label, sleepers(input), { help: input.help, error });
    if (input.type === "choice") return field(input.label, segmented(input.options, state.values[input.id], v => { set(v); change({}); }, input.options.length === 4 && input.options.every(o => o.label.length < 15) ? "pairs" : input.options.length > 4 || input.options.some(o => o.label.length > 14) ? "stacked" : ""), { help: input.help, error });
    if (input.type === "check") return tick(input.id, input.label, state.values[input.id], v => { set(v); change({}, false); });
    const box = h("input", { id: `f-${input.id}`, name: input.id, inputmode: "decimal", autocomplete: "off", enterkeyhint: "done", "aria-invalid": error ? "true" : null,
      oninput: e => { state.text[input.id] = e.target.value; change({}, false); }, onkeydown: e => { if (e.key === "Enter") ask(); } });
    box.value = state.text[input.id] ?? "";
    return field(input.label + (input.optional && !defect().requireAny?.includes(input.id) ? " (optional)" : ""), h("div", { class: "number" }, box, h("span", {}, input.unit ?? "")), { help: input.help, error, id: box.id });
  }

  const tick = (name, label, checked, onChange) => {
    const box = h("input", { type: "checkbox", name, onchange: e => onChange(e.target.checked) }); box.checked = Boolean(checked);
    return h("label", { class: "tick" }, box, h("span", {}, label));
  };

  function draw() {
    const d = defect(), e = state.errors;
    // Everything is drawn again, so remember which control had the keyboard and give it back.
    const controls = part => [...part.querySelectorAll("button, input")];
    const part = entry.find(p => p.contains(p.ownerDocument.activeElement)), at = part ? controls(part).indexOf(part.ownerDocument.activeElement) : -1;
    place.replaceChildren(...[
      field("Track", segmented(pack.gauges, state.gauge, gauge => change({ gauge })), { error: e.gauge }),
      ...(track()?.notCovered ? [] : [
        field("Line speed, freight / passenger km/h", segmented(pack.bands.map(b => ({ id: b, label: b })), state.band, band => change({ band }), "speeds"),
          { error: e.band, help: d && !d.usesBand ? "This defect's table does not depend on line speed." : "If your speed is between two bands, use the higher one." }),
      ]),
    ].filter(Boolean));
    form.replaceChildren(...[
      ...(track()?.notCovered ? [] : [
        field("Defect", h("button", { type: "button", id: "defect-button", class: d ? "pick" : "pick empty", onclick: openPicker }, h("span", {}, d ? d.label : "Choose the defect"), icon("open")), { error: e.defect }),
        ...(d?.inputs ?? []).map(inputField),
        ...(d?.toggles ?? []).map(t => tick(t.id, t.label, state.toggles[t.id], v => { state.toggles[t.id] = v; change({}, false); })),
      ]),
    ].filter(Boolean));
    if (at >= 0) controls(part)[at]?.focus({ preventScroll: true });
  }

  function chooseDefect(id) {
    picker.close();
    recent = [id, ...recent.filter(r => r !== id)].slice(0, 6);
    change({ defectId: id, text: {}, values: {}, toggles: {} });
    form.querySelector(".number input")?.focus();
  }

  function openPicker() {
    const listBox = h("div", { id: "defect-list" }), search = h("input", { id: "defect-search", type: "search", placeholder: "Search defects", "aria-label": "Search defects", autocomplete: "off", oninput: fill });
    const item = d => h("button", { type: "button", onclick: () => chooseDefect(d.id) }, d.label);
    function fill() {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
      const found = pack.defects.filter(d => words.every(w => `${d.label} ${d.group}`.toLowerCase().includes(w)));
      const groups = [...new Set(found.map(d => d.group))];
      listBox.replaceChildren(...(groups.length ? groups.map(g => h("section", {}, h("h3", {}, g), found.filter(d => d.group === g).map(item))) : [h("p", { class: "help" }, "No defect matches. Try fewer letters.")]));
    }
    fill();
    const past = recent.map(id => pack.defects.find(d => d.id === id));
    picker.replaceChildren(h("header", {}, h("h2", {}, "Choose the defect"), h("button", { type: "button", class: "quiet", onclick: () => picker.close() }, "Close"), search),
      past.length ? h("section", { id: "recent" }, h("h3", {}, "Recent"), past.map(item)) : "", listBox);
    picker.showModal();
    if (matchMedia("(pointer: fine)").matches) search.focus(); // on a phone this would bring up the keyboard over the list
  }

  function openSettings() {
    settings.replaceChildren(h("header", {}, h("h2", {}, "Settings"), h("button", { type: "button", class: "quiet", onclick: () => settings.close() }, "Close")),
      h("p", {}, `Rule pack dated ${pack.issued}, ${pack.defects.length} defects`),
      h("ul", { class: "plain" }, Object.values(pack.documents).map(d => h("li", {}, `${d.number}, revision ${d.revision}`))),
      packLoader({ current: pack, onReady: next => { settings.close(); startApp(root, { ...options, pack: next, message: null }); } }), h("p", { class: "help" }, `App version ${APP_VERSION}`), offlineStatus(offline) ?? "");
    settings.showModal();
  }

  function ask() {
    const query = { gauge: state.gauge, band: state.band, defectId: state.defectId, values: {}, toggles: { ...state.toggles } }, d = defect(), typed = {};
    for (const i of d?.inputs ?? []) {
      if (i.type === "number") {
        const raw = (state.text[i.id] ?? "").trim(), n = parseNumber(raw);
        if (raw && n === null) typed[i.id] = "Enter a number, such as 27 or 27.5.";
        else if (raw) query.values[i.id] = n;
      } else if (i.type === "sleepers") query.values[i.id] = state.values[i.id]?.includes(true) ? [...state.values[i.id]] : undefined;
      else query.values[i.id] = state.values[i.id];
    }
    const result = lookup(pack, query);
    if (Object.keys(typed).length || result.status === "needInput") {
      state.errors = { ...result.errors, ...typed }; clearAnswer(); draw();
      [...place.querySelectorAll(".error"), ...form.querySelectorAll(".error")][0]?.closest(".field")?.scrollIntoView({ block: "center" });
      return;
    }
    state.errors = {}; draw(); state.result = result;
    const entered = (d?.inputs ?? []).filter(i => i.type === "number" && query.values[i.id] !== undefined).map(i => `${query.values[i.id]}${i.unit === "%" ? "%" : ` ${i.unit ?? ""}`}`);
    const asked = result.source ? [d.label, ...entered, d.usesBand && `at ${state.band}`, track().label].filter(Boolean).join(", ") : track().label;
    out.replaceChildren(answerPanel(pack, result, asked));
    action.textContent = "Change details";
    out.firstChild.focus({ preventScroll: true }); out.firstChild.scrollIntoView({ block: "start" });
    const spot = h("p", { id: "location" }, "Finding rough location...");
    out.querySelector(".answer-side").append(spot);
    readLocation(geolocation).then(reading => { spot.textContent = describeLocation(reading); });
    onLookup(query, result);
  }

  root.replaceChildren(h("main", { class: "app" },
    h("div", { class: "entry" },
      h("header", { class: "top" }, h("h1", {}, "Track Inspector"), h("button", { type: "button", id: "settings-button", class: "quiet", onclick: openSettings }, icon("settings"), "Settings")),
      h("div", { class: "shell" }, place),
      h("div", { class: "ground" }, needsInstall && installSteps(), offlineStatus(offline, true), form),
      h("div", { class: "bar" }, action)),
    h("div", { class: "pane" }, out, idle())), picker, settings);
  clearAnswer(); draw();
}

function packLoader({ current = null, onReady }) {
  const note = h("p", { class: "error", role: "alert" }), confirm = h("div");
  const keep = async pack => {
    try { await savePack(pack); } catch (e) { note.textContent = `${e.message}. The old pack is still in use.`; return; }
    askToPersist(); onReady(pack);
  };
  const input = h("input", { type: "file", accept: ".json,application/json", onchange: async () => {
    const [file] = input.files; if (!file) return;
    note.textContent = ""; confirm.replaceChildren();
    const { pack, error } = await readPackFile(file); input.value = "";
    if (error) { note.textContent = error; return; }
    if (!isOlder(pack, current)) return keep(pack);
    note.textContent = `This pack is dated ${pack.issued}. It is older than the one in use, ${current.issued}.`;
    confirm.replaceChildren(h("button", { type: "button", onclick: () => keep(pack) }, "Use the older pack"));
  } });
  return h("div", { class: "loader" }, h("label", { class: "file" }, h("span", {}, "Load rule pack"), input), note, confirm);
}

// Fills the answer side on a PC until there is an answer.
const idle = () => h("div", { class: "idle" }, h("div", { class: "blank-track", "aria-hidden": "true" }), h("p", {}, "Your answer will show here."), h("p", { class: "help" }, "Choose the track, the line speed and the defect, then get the response."));

const installSteps = () => h("section", { class: "install" }, h("h2", {}, "Add this app to your home screen first"),
  h("ol", {}, ["Tap the Share button in Safari.", "Tap Add to Home Screen, then Add.", "Open Track from your home screen and load the rule pack there."].map(t => h("li", {}, t))),
  h("p", { class: "help" }, "The home screen app keeps its own data. A rule pack loaded here in Safari will not appear there."));

function loadScreen(root, options) {
  const { message, needsInstall, offline } = options;
  root.replaceChildren(h("header", { class: "top" }, h("h1", {}, "Track Inspector")), h("main", { class: "load" },
    needsInstall && installSteps(),
    h("h2", {}, "Load your rule pack"),
    h("p", {}, "This app needs your rule pack before it can answer anything. Save the file on this device, then choose it here."),
    message && h("p", { class: "error" }, message),
    packLoader({ onReady: pack => startApp(root, { ...options, pack, message: null }) }), h("p", { class: "help" }, "The rule pack stays on this device."), offlineStatus(offline)));
}
