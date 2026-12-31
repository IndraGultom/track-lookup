/** Makes an element. Strings become text, never HTML. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return node;
}

const SHAPES = {
  settings: "M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5v5M8 14.5v5",
  open: "m9 5 7 7-7 7",
  caution: "M12 3.5 21.5 20h-19zM12 10v4.5M12 17.2v.1",
};
/** A line icon. It is decoration beside words, so screen readers skip it. */
export function icon(name) {
  const make = (tag, props) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in props) n.setAttribute(k, props[k]); return n; };
  const node = make("svg", { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true" });
  node.append(make("path", { d: SHAPES[name] }));
  return node;
}
