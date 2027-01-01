import { minClearance, minH, minSide, span, valid } from "./layout.mjs";

const format = "trayform";
const version = 1;
const tolerance = 1e-6;
const settings = [
  ["w", "drawer width", 40, 2000],
  ["d", "drawer depth", 40, 2000],
  ["h", "drawer height", 10, 400],
  ["r", "corner radius", 5, 30],
  ["wall", "wall thickness", 0.4, 15],
  ["base", "floor thickness", 0.4, 15],
  ["gap", "gap between bins", minClearance, 5],
];
const layoutFields = [
  ...settings.map(([key]) => key),
  "height",
  "margin",
  "customFit",
  "cols",
  "rows",
  "bins",
  "i",
];
const binFields = ["id", "x", "y", "w", "d", "h", "custom", "cut"];
const cutFields = ["right", "front", "w", "d"];

const record = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const inRange = (value, min, max) =>
  Number.isFinite(value) && value >= min && value <= max;

function keepFields(value, fields) {
  for (const field of Object.keys(value)) {
    if (!fields.includes(field)) delete value[field];
  }
}

export function encodeProject(state) {
  return JSON.stringify({ format, version, layout: state }, null, 2);
}

export function decodeProject(text) {
  if (typeof text !== "string") throw new Error("Project data must be text.");
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("The project file does not contain valid JSON.");
  }
  if (!record(data))
    throw new Error("The file does not contain a Trayform layout.");

  const wrapped = ["format", "version", "layout"].some((key) =>
    Object.hasOwn(data, key),
  );
  if (wrapped && data.format !== format)
    throw new Error("The file does not contain a Trayform project.");
  if (wrapped && data.version !== version)
    throw new Error("This Trayform project version is unsupported.");
  const layout = wrapped ? data.layout : data;
  if (!record(layout))
    throw new Error("The file does not contain a Trayform layout.");

  for (const [key, label, min, max] of settings) {
    if (!inRange(layout[key], min, max))
      throw new Error(`The project has an invalid ${label}.`);
  }
  for (const [key, label] of [
    ["cols", "column"],
    ["rows", "row"],
  ]) {
    if (!Number.isInteger(layout[key]) || !inRange(layout[key], 1, 48))
      throw new Error(`The project has an invalid ${label} count.`);
  }
  if (!inRange(layout.height, minH(layout), layout.h - 1))
    throw new Error("The project has an invalid default bin height.");

  // Older autosaves used half the bin gap as the drawer margin, and had no IDs.
  const migrate = !wrapped && layout.margin === undefined;
  if (migrate) layout.margin = layout.gap / 2;
  if (!inRange(layout.margin, minClearance, 6))
    throw new Error("The project has an invalid gap at the drawer walls.");
  if (Object.hasOwn(layout, "customFit") && layout.customFit !== true)
    throw new Error("The project has an invalid custom fit setting.");
  if (!Array.isArray(layout.bins))
    throw new Error("The project has an invalid bin list.");
  if (
    !Number.isInteger(layout.i) ||
    !inRange(layout.i, 0, Math.max(0, layout.bins.length - 1))
  )
    throw new Error("The project has an invalid selected bin.");

  const ids = new Set();
  const width = span(layout, "w");
  const depth = span(layout, "d");
  const minimum = minSide(layout) + layout.gap - tolerance;
  const minHeight = minH(layout);
  for (const [index, bin] of layout.bins.entries()) {
    const name = `Bin ${index + 1}`;
    if (!record(bin)) throw new Error(`${name} is invalid.`);
    if (migrate) {
      bin.id = index + 1;
      bin.custom = bin.h !== layout.height;
    }
    if (!Number.isSafeInteger(bin.id) || bin.id < 1)
      throw new Error(`${name} has an invalid ID.`);
    if (ids.has(bin.id)) throw new Error(`${name} repeats an existing bin ID.`);
    ids.add(bin.id);

    if (
      !inRange(bin.x, -tolerance, width) ||
      !inRange(bin.y, -tolerance, depth) ||
      !Number.isFinite(bin.w) ||
      !Number.isFinite(bin.d) ||
      bin.w < minimum ||
      bin.d < minimum ||
      bin.x + bin.w > width + tolerance ||
      bin.y + bin.d > depth + tolerance
    )
      throw new Error(`${name} has an invalid footprint.`);
    if (!inRange(bin.h, minHeight, layout.h - 1 + tolerance))
      throw new Error(`${name} has an invalid height.`);
    if (bin.custom !== undefined && typeof bin.custom !== "boolean")
      throw new Error(`${name} has an invalid custom height setting.`);

    const cut = bin.cut;
    if (cut !== undefined) {
      if (
        !record(cut) ||
        typeof cut.right !== "boolean" ||
        typeof cut.front !== "boolean" ||
        !inRange(cut.w, 1, bin.w) ||
        !inRange(cut.d, 1, bin.d) ||
        cut.w === bin.w ||
        cut.d === bin.d
      )
        throw new Error(`${name} has an invalid corner cutout.`);
      keepFields(cut, cutFields);
    }
    keepFields(bin, binFields);
  }
  keepFields(layout, layoutFields);
  if (!valid(layout))
    throw new Error(
      "The project contains overlapping bins or a cutout that leaves too little room for the bin walls.",
    );
  return layout;
}
