import {
  createIcons,
  Layers,
  SunMoon,
  Star,
  UserPlus,
  Spool,
  CircleCheck,
  Info,
  X,
  Undo2,
  Redo2,
  FolderOpen,
  ChevronDown,
  FileUp,
  FileDown,
  Ellipsis,
  Map as MapIcon,
  Download,
  Ruler,
  LayoutGrid,
  Box,
  Plus,
  Grid3x3,
  RotateCcw,
  PanelsTopLeft,
  Minus,
  Maximize,
  Trash2,
} from "lucide";
import { zipSync, strToU8 } from "fflate";
import { stl } from "./model.mjs";
import {
  defaults,
  grid,
  valid,
  size,
  control,
  dragEdge,
  moveBin,
  setBin,
  drawerMin,
  setDrawer,
  minH,
  minSide,
  clamp,
  label,
  insert,
  gaps,
} from "./layout.mjs";
import { guide, pdf } from "./guide.mjs";
import { bedFit, defaultBed, validBed } from "./bed.mjs";
import { preview } from "./preview.mjs";
import { decodeProject, encodeProject } from "./project.mjs";
import { openLibrary } from "./library.mjs";
import { gallery } from "./gallery.mjs";
createIcons({
  icons: {
    Layers,
    SunMoon,
    Star,
    UserPlus,
    Spool,
    CircleCheck,
    Info,
    X,
    Undo2,
    Redo2,
    FolderOpen,
    ChevronDown,
    FileUp,
    FileDown,
    Ellipsis,
    Map: MapIcon,
    Download,
    Ruler,
    LayoutGrid,
    Box,
    Plus,
    Grid3x3,
    RotateCcw,
    PanelsTopLeft,
    Minus,
    Maximize,
    Trash2,
  },
});
const $ = (id) => document.getElementById(id),
  click = (id, f) => ($(id).onclick = f);
const morePanel = $("morePanel");
function closeActions() {
  morePanel.hidePopover();
  $("moreActions").focus();
}
morePanel.addEventListener("click", (event) => {
  if (event.target.closest("button")) closeActions();
}, true);
const theme = $("theme");
const themeStorageKey = "trayform.theme";
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
try {
  const savedTheme = localStorage.getItem(themeStorageKey);
  if (savedTheme === "dark" || savedTheme === "light") theme.value = savedTheme;
} catch {
  // The selector remains usable when browser storage is unavailable.
}
function applyTheme() {
  document.documentElement.dataset.theme =
    theme.value === "system"
      ? (systemTheme.matches ? "dark" : "light")
      : theme.value;
}
theme.addEventListener("change", () => {
  applyTheme();
  closeActions();
  try {
    localStorage.setItem(themeStorageKey, theme.value);
  } catch {
    // Keep the selected theme for the current page.
  }
});
systemTheme.addEventListener("change", applyTheme);
applyTheme();

const fresh = () => ({ ...defaults, bins: grid(defaults), i: 0 });
let s = fresh(),
  unit = 1,
  plan = false,
  past = [],
  future = [],
  timer,
  draft;
const bedStorageKey = "trayform.printBed";
let bed = defaultBed;
try {
  const savedBed = JSON.parse(localStorage.getItem(bedStorageKey));
  if (validBed(savedBed)) bed = savedBed;
} catch {
  // Keep using the default bed if browser storage is unavailable.
}

let mode = "bins",
  shared = false,
  spaces = null,
  chosen = 0,
  shape = "Rectangle";
const fmt = (v) => +(v / unit).toFixed(unit === 1 ? 2 : 4);
const units = () => (unit === 1 ? "mm" : "in");
const measurement = (dims) => dims.map(fmt).join(" × ") + " " + units();
const active = (el, on) => {
  el.classList.toggle("active", on);
  el.setAttribute("aria-pressed", on);
};
function message(t) {
  $("notice").textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => ($("notice").textContent = ""), 3500);
}
function select(i) {
  s.i = i;
  tab("bins");
}
function tab(next) {
  mode = next;
  spaces = null;
  render();
  document.querySelector("aside").scrollTop = 0;
}
function choose(i) {
  chosen = i;
  shape =
    spaces[i]["L-shaped"]?.cut &&
    spaces[i].Rectangle.w * spaces[i].Rectangle.d <
      spaces[i]["L-shaped"].w * spaces[i]["L-shaped"].d
      ? "L-shaped"
      : "Rectangle";
  render();
}
function update(n) {
  let proposals = spaces?.map((g, j) =>
    j === chosen ? g[shape] : g.Rectangle,
  );
  view.update(n, n.i, { drawer: mode === "drawer", shared, proposals, chosen });
  $("info").textContent =
    n.bins.length + (n.bins.length === 1 ? " bin · " : " bins · ") + measurement([n.w, n.d, n.h]);
  let b = n.bins[n.i];
  $("id").textContent = b ? label(b) : "+";
  $("measure").textContent = b
    ? measurement(size(n, b))
    : "No bins yet · Add bin";
  $("single").hidden = !b;
}
function live(n, movingRange) {
  if (valid(n)) {
    draft = n;
    update(n);
    refreshFields(n, movingRange);
    const dims =
      mode === "drawer"
        ? [n.w, n.d, n.h]
        : n.bins.length
          ? size(n, n.bins[n.i])
          : [];
    $("hint").textContent = measurement(dims);
  }
}
function finish(cancel = false) {
  let n = draft;
  draft = null;
  if (n && !cancel) commit(n);
  else render();
}
const view = preview(
  $("scene"),
  $("labels"),
  select,
  (axis, end, delta, done, alt) => {
    if (done) return finish(done === "cancel");
    if (!delta) return live(s);
    let n = structuredClone(s);
    if (mode === "drawer") {
      let k = { x: "w", y: "d", h: "h" }[axis];
      setDrawer(
        n,
        k,
        clamp(
          +(s[k] + delta).toFixed(2),
          drawerMin(s, k),
          k === "h" ? 400 : 2000,
        ),
      );
    } else if (axis === "h")
      setBin(n, "h", +(n.bins[n.i].h + delta).toFixed(2));
    else dragEdge(n, axis, end, delta, shared, $("snap").checked && !alt);
    live(n);
  },
  choose,
  (i, dx, dy, done, alt) => {
    const start = s.bins[i];
    if (done === "cancel" || !start) return finish(true);
    if (done) {
      const b = draft?.bins[i];
      if (!b || (b.x === start.x && b.y === start.y)) {
        finish(true);
        if (Math.hypot(dx, dy) > 3)
          message("No room there. Drag to open space or shrink a bin first.");
        return;
      }
      mode = "bins";
      return finish();
    }
    const n = structuredClone(s);
    n.i = i;
    const previous = draft?.i === i ? draft.bins[i] : undefined;
    moveBin(n, i, dx, dy, $("snap").checked && !alt, previous);
    const b = n.bins[i];
    // Avoid rebuilding the same preview while held against a wall or bin.
    if (previous && previous.x === b.x && previous.y === b.y) return;
    live(n);
    if (mode === "bins") $("pick").value = String(i);
    const left = fmt(b.x + n.margin);
    const back = fmt(b.y + n.margin);
    $("hint").textContent =
      `${label(b)} · Left ${left} · Back ${back} ${units()}`;
  },
);
function commit(n) {
  if (!valid(n)) {
    message(
      "Each bin needs at least " +
        minSide(n) +
        " mm per side. Check the gaps and wall thickness.",
    );
    render();
    return;
  }
  if (JSON.stringify(n) !== JSON.stringify(s)) {
    past.push(s);
    if (past.length > 80) past.shift();
    future = [];
    s = n;
    spaces = null;
  }
  render();
}
function change(fn) {
  let n = structuredClone(s);
  fn(n);
  commit(n);
}
function fields(id, items, action, movingRange) {
  let count = id === "counts",
    el = $(id);
  items.forEach(([key, title, value, min, max, slider], i) => {
    let l = el.children[i];
    if (!l) {
      l = document.createElement("label");
      l.innerHTML =
        title +
        "<div>" +
        (count ? "<button>−</button>" : "") +
        '<input aria-label="' +
        title +
        '" type="number" step="any">' +
        (count ? "<button>+</button>" : "<span></span>") +
        "</div>" +
        (slider
          ? '<input type="range" aria-label="' + title + ' slider" step="any">'
          : "");
      el.append(l);
    }
    let input = l.querySelector("input"),
      range = l.querySelector("[type=range]");
    function apply(v) {
      if (!count) v = +(v * unit).toFixed(5);
      if (!Number.isFinite(v) || (count && !Number.isInteger(v))) {
        render();
        return;
      }
      if ((v < min - 0.0001 || v > max + 0.0001) && id !== "part")
        message(
          title +
            " range " +
            fmtCount(min) +
            "–" +
            fmtCount(max) +
            (count ? "" : " " + units()),
        );
      change((n) => action(n, key, clamp(v, min, max)));
    }
    const fmtCount = (x) => (count ? x : fmt(x));
    input.value = fmtCount(value);
    input.onchange = () => apply(input.valueAsNumber);
    input.onkeydown = (e) => {
      if (e.key === "Enter") input.blur();
    };
    l.querySelectorAll("button").forEach((btn, j) => {
      btn.ariaLabel = (j ? "Increase " : "Decrease ") + title;
      btn.disabled = j ? value >= max : value <= min;
      btn.onclick = () => apply(+input.value + (j ? 1 : -1));
    });
    if (!count) l.querySelector("span").textContent = units();
    if (range) range.setAttribute("aria-valuetext", fmt(value) + " " + units());
    if (range && range !== movingRange) {
      range.min = min;
      range.max = max;
      range.value = value;
      range.disabled = max - min < 0.00001;
      range.oninput = () => {
        let n = structuredClone(s);
        action(n, key, clamp(+range.valueAsNumber.toFixed(2), min, max));
        live(n, range);
      };
      range.onchange = () => finish();
      range.onpointerup = () => {
        if (draft) finish();
      };
      range.onpointercancel = () => finish(true);
    }
  });
}
function refreshFields(n, movingRange) {
  // Keep the active slider's mapping to the original layout until it commits.
  const updateFields = (id, items, action) =>
    fields(id, items, action, movingRange);
  if (mode === "drawer") {
    updateFields(
      "dims",
      [
        ["w", "Drawer width", n.w, drawerMin(n, "w"), 2000, true],
        ["d", "Drawer depth", n.d, drawerMin(n, "d"), 2000, true],
        ["h", "Drawer height", n.h, drawerMin(n, "h"), 400, true],
      ],
      setDrawer,
    );
  } else if (mode === "layout") {
    updateFields(
      "counts",
      [
        ["cols", "Columns", n.cols, 1, 48],
        ["rows", "Rows", n.rows, 1, 48],
      ],
      (a, k, v) => {
        a[k] = v;
        rebuild(a);
      },
    );
  } else {
    if (n.bins.length) {
      let vals = size(n, n.bins[n.i]);
      updateFields(
        "part",
        ["w", "d", "h"].map((k, j) => {
          let c = control(n, n.i, k, shared);
          return [
            k,
            ["Bin width", "Bin depth", "Bin height"][j],
            vals[j],
            c.min,
            c.max,
            true,
          ];
        }),
        (a, k, v) => setBin(a, k, v, shared),
      );
    }
    updateFields(
      "all",
      [
        ["height", "Default height", n.height, minH(n), n.h - 1],
        ["r", "Corner radius", n.r, 5, 30, true],
      ],
      (a, k, v) => {
        a[k] = v;
        if (k === "height") for (let b of a.bins) if (!b.custom) b.h = v;
      },
    );
    updateFields(
      "fitFields",
      [
        ["margin", "Gap at drawer walls", n.margin, 0.2, 6],
        ["gap", "Gap between bins", n.gap, 0.2, 5],
        ["wall", "Wall thickness", n.wall, 0.4, 15],
        ["base", "Floor thickness", n.base, 0.4, 15],
      ],
      setDrawer,
    );
  }
}
function printBedFields() {
  for (const [key, input] of [
    ["w", $("bedWidth")],
    ["d", $("bedDepth")],
  ]) {
    input.value = fmt(bed[key]);
    input.nextElementSibling.textContent = units();
    input.onkeydown = (e) => {
      if (e.key === "Enter") input.blur();
    };
    input.onchange = () => {
      const value = input.valueAsNumber;
      const mm =
        value === fmt(1)
          ? 1
          : value === fmt(10000)
            ? 10000
            : +(value * unit).toFixed(5);
      const next = { ...bed, [key]: mm };
      if (validBed(next)) {
        bed = next;
        try {
          localStorage.setItem(bedStorageKey, JSON.stringify(bed));
        } catch {
          message("The print bed setting is saved for this session only.");
        }
      } else {
        message(
          "Print bed dimensions must be " +
            measurement([1]) +
            " to " +
            measurement([10000]) +
            ".",
        );
      }
      render();
    };
  }
}
function rebuild(n) {
  n.bins = grid(n);
  n.i = 0;
}
function render() {
  autosave();
  let empty = !s.bins.length;
  for (let [id, visible] of Object.entries({
    setup: mode === "drawer",
    grid: mode === "layout",
    editor: mode === "bins",
    settings: mode === "bins",
    add: mode !== "drawer",
    create: !!spaces,
  }))
    $(id).hidden = id === "create" ? !visible : !!spaces || !visible;
  for (let id of ["edit", "remove"]) $(id).hidden = empty;
  for (let id of ["drawer", "layout", "bins"]) active($(id), mode === id);
  for (let [id, on] of Object.entries({
    mm: unit === 1,
    inch: unit !== 1,
    plan,
    orbit: !plan,
    shared,
    alone: !shared,
  }))
    active($(id), on);
  $("undo").disabled = !past.length;
  $("redo").disabled = !future.length;
  $("removeAll").disabled = empty;
  $("binChoices").hidden = empty;
  $("emptyBins").hidden = !empty;
  $("kit").disabled = $("guide").disabled = empty;
  const touch = matchMedia("(pointer: coarse)").matches;
  const hint = $("hint");
  if (spaces) {
    hint.textContent = spaces.length
      ? "Choose an open space · Preview a shape"
      : "Shrink or delete a bin to make room";
  } else if (empty) {
    hint.textContent = "Add a bin or reset the grid to get started";
  } else if (plan) {
    hint.textContent = touch
      ? "Drag names to move · Swipe to pan"
      : "Drag names to move · Drag handles to resize · Alt skips snapping";
  } else {
    hint.textContent = touch
      ? "Drag names to move · Drag elsewhere to orbit"
      : "Drag names to move · Drag to orbit · Right-drag to pan · Scroll to zoom";
  }
  $("help").textContent = shared
    ? "Move the divider and resize bins touching its opposite side."
    : "Drag one edge to make space. It stops at the nearest bin or drawer wall.";
  if (mode === "layout") {
    $("choices").replaceChildren(
      ...s.bins.map((b, i) => {
        let btn = document.createElement("button");
        btn.textContent = label(b);
        btn.onclick = () => select(i);
        active(btn, i === s.i);
        return btn;
      }),
    );
  }
  if (mode === "bins") {
    $("pick").replaceChildren(
      ...s.bins.map((b, i) => new Option(label(b), i, false, i === s.i)),
    );
  }
  if (spaces) {
    $("options").hidden = !spaces.length;
    $("cancel").textContent = spaces.length ? "Cancel" : "Back to editing";
    $("choose").textContent = spaces.length
      ? "Choose a numbered gap, then select a shape."
      : "No opening fits a new bin. Choose Bins → Bin only and shrink a bin to leave at least " +
        measurement([minSide(s), minSide(s)]) +
        " plus clearance.";
    if (spaces.length) {
      $("gap").replaceChildren(
        ...spaces.map(
          (g, i) => new Option(
            "Gap " + (i + 1) + " · " + measurement(size(s, g.Rectangle).slice(0, 2)),
            i, false, i === chosen,
          ),
        ),
      );
      for (let btn of $("shapes").children) {
        btn.disabled = !spaces[chosen][btn.textContent];
        active(btn, btn.textContent === shape);
      }
      $("proposed").textContent = measurement(size(s, spaces[chosen][shape]));
    }
  }
  const oversized = [];
  const rotated = [];
  for (let b of s.bins) {
    const fit = bedFit(s, b, bed);
    if (fit === "oversize") oversized.push(b);
    if (fit === "rotate") rotated.push(b);
  }
  const binNames = (bins) =>
    bins.slice(0, 4).map(label).join(", ") +
    (bins.length > 4 ? " and " + (bins.length - 4) + " more" : "");
  $("warning").textContent = oversized.length
    ? binNames(oversized) +
      " exceed" +
      (oversized.length === 1 ? "s" : "") +
      " the " +
      measurement([bed.w, bed.d]) +
      " print bed."
    : "";
  $("rotateWarning").textContent = rotated.length
    ? binNames(rotated) +
      (rotated.length === 1 ? " fits" : " fit") +
      " the print bed after a 90° rotation."
    : "";
  if (mode === "drawer") printBedFields();
  refreshFields(s);
  update(s);
}
click("undo", () => {
  spaces = null;
  future.push(s);
  s = past.pop();
  render();
});
click("redo", () => {
  spaces = null;
  past.push(s);
  s = future.pop();
  render();
});
for (let id of ["drawer", "layout", "bins"]) click(id, () => tab(id));
click("next", () => tab("layout"));
click("mm", () => {
  unit = 1;
  render();
});
click("inch", () => {
  unit = 25.4;
  render();
});
click("reset", () => {
  shared = false;
  $("snap").checked = true;
  commit(fresh());
  view.reset();
});
click("even", () => change(rebuild));
click("removeAll", () =>
  change((n) => {
    n.bins = [];
    n.i = 0;
  }),
);
click("shared", () => {
  shared = true;
  render();
});
click("alone", () => {
  shared = false;
  render();
});
$("pick").onchange = (e) => select(+e.target.value);
click("remove", () =>
  change((n) => {
    n.bins.splice(n.i, 1);
    n.i = Math.max(0, Math.min(n.i, n.bins.length - 1));
  }),
);
function start() {
  spaces = gaps(s);
  if (spaces.length) choose(0);
  else render();
  document.querySelector("aside").scrollTop = 0;
}
click("add", start);
click("select", () => (s.bins.length ? select(s.i) : start()));
click("cancel", () => {
  spaces = null;
  render();
});
$("gap").onchange = (e) => choose(+e.target.value);
for (let btn of $("shapes").children)
  btn.onclick = () => {
    shape = btn.textContent;
    render();
  };
click("confirm", () => {
  mode = "bins";
  change((n) => insert(n, spaces[chosen][shape]));
});
for (let id of ["orbit", "plan"])
  click(id, () => {
    plan = id === "plan";
    view.reset(plan);
    render();
  });
click("plus", () => view.magnify(1.2));
click("minus", () => view.magnify(1 / 1.2));
click("fit", () => view.reset());
document.onkeydown = (e) => {
  if (document.body.inert || document.querySelector("dialog[open]")) return;
  if (e.key === "Escape" && spaces) {
    spaces = null;
    render();
  }
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "z" &&
    e.target.tagName !== "INPUT"
  ) {
    e.preventDefault();
    if (draft) return;
    $(e.shiftKey ? "redo" : "undo").click();
  }
};
function projectFileName(name, extension) {
  return name.replace(/[\\/:*?"<>|]/g, "_") + extension;
}
function download(file, data, type = "application/octet-stream") {
  let link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
click("saveProject", () => {
  try {
    download("Trayform.json", encodeProject(s), "application/json");
  } catch (error) {
    message(error.message);
  }
});
const projectFile = $("projectFile");
click("openProject", () => projectFile.click());
projectFile.onchange = async () => {
  const file = projectFile.files[0];
  projectFile.value = "";
  if (!file) return;
  $("openProject").disabled = true;
  $("myProjects").disabled = true;
  try {
    if (file.size > 4 * 1024 * 1024)
      throw new Error("Project files must be 4 MB or smaller.");
    const text = await file.text().catch(() => {
      throw new Error("The project file could not be read.");
    });
    const project = decodeProject(text);
    draft = null;
    spaces = null;
    commit(project);
    message("Project opened.");
  } catch (error) {
    message(error.message);
  } finally {
    $("openProject").disabled = false;
    $("myProjects").disabled = !library;
  }
};
click("single", () =>
  download(label(s.bins[s.i]) + ".stl", stl(s, s.bins[s.i])),
);
const supportDialog = $("supportDialog");
supportDialog.querySelector(".support-footer").before(
  document.querySelector("#aboutDialog .support").cloneNode(true),
);
const hideSupport = $("hideSupport");
function showExportSupport() {
  try {
    if (hideSupport.onchange)
      hideSupport.checked = localStorage.getItem("trayform.hideSupport") === "1";
  } catch {
    // Keep using the checkbox state if storage is blocked.
  }
  if (!hideSupport.checked && !supportDialog.open) supportDialog.showModal();
}
hideSupport.onchange = () => {
  try {
    if (hideSupport.checked) localStorage.setItem("trayform.hideSupport", "1");
    else localStorage.removeItem("trayform.hideSupport");
  } catch {
    hideSupport.parentElement.lastChild.textContent = " Hide until reload";
    hideSupport.onchange = null;
  }
};
click("kit", async () => {
  const filename = projectFileName(current?.name ?? "Trayform", ".zip");
  let state = structuredClone(s),
    printBed = { ...bed },
    files = {
      "Guide.pdf": await pdf(state, printBed),
      "Guide.html": strToU8(
        '<!doctype html><meta charset="utf-8"><title>Placement guide</title>' +
          guide(state, printBed),
      ),
    };
  for (let b of state.bins) files[label(b) + ".stl"] = stl(state, b);
  download(filename, zipSync(files));
  showExportSupport();
});
click("guide", () => {
  $("map").innerHTML = guide(s, bed);
  $("placement").showModal();
});
click("pdf", async () =>
  download("Guide.pdf", await pdf(structuredClone(s), bed), "application/pdf"),
);
click("close", () => $("placement").close());
click("about", () => $("aboutDialog").showModal());
click("print", () => window.print());

// Keep the editor's mutable selection and undo history separate from the
// persisted snapshot. Only committed renders, never drag previews, reach here.
let library, current, lastLayout;
let writes = Promise.resolve();
function storageFailure(error) {
  library = null;
  $("myProjects").disabled = true;
  projects.status(current, "Unsaved");
  const warning = $("storageWarning");
  warning.hidden = false;
  warning.textContent =
    (error.code === "PROJECT_CONFLICT"
      ? error.message
      : error.name === "QuotaExceededError"
        ? "Browser storage is full."
        : "Project storage is unavailable.") +
    " Autosave is off. Download JSON to keep your changes before reloading.";
}
function autosave() {
  if (!library) return;
  const serialized = JSON.stringify(s);
  if (lastLayout === serialized) return;
  lastLayout = serialized;
  projects.status(current, "Saving…");
  // Each write needs the revision returned by the preceding transaction.
  const pending = writes
    .then(async () => {
      if (!library) return;
      current = await library.save(current, JSON.parse(serialized));
      if (writes === pending) projects.status(current, "Saved");
    })
    .catch(storageFailure);
  writes = pending;
}
function activate(record) {
  current = record;
  s = structuredClone(record.layout);
  lastLayout = JSON.stringify(s);
  past = [];
  future = [];
  draft = spaces = null;
  shared = false;
  projects.status(current, "Saved");
  tab("bins");
  view.reset(plan);
}
const projects = gallery({
  async list() {
    await writes;
    if (!library) throw new Error($("storageWarning").textContent);
    return { records: await library.list(), activeId: current.id };
  },
  async create(name) {
    activate(await library.create(name, fresh()));
  },
  async open(record) {
    const opened = await library.open(record);
    if (opened.id !== current.id || opened.revision !== current.revision)
      activate(opened);
  },
  async rename(record, name) {
    const renamed = await library.rename(record, name);
    if (current.id === renamed.id) {
      // The gallery can have a newer snapshot than this tab's editor.
      if (record.revision !== current.revision) return activate(renamed);
      current = renamed;
      projects.status(current, "Saved");
    }
  },
  async duplicate(record, name) {
    activate(await library.duplicate(record, name));
  },
  async remove(record) {
    const next = await library.remove(record);
    if (record.id === current.id) activate(next);
  },
  async download(record) {
    download(projectFileName(record.name, ".json"), encodeProject(record.layout), "application/json");
  },
});

async function startEditor() {
  document.body.inert = true;
  $("myProjects").disabled = true;
  projects.status(null, "Loading…");
  try {
    library = await openLibrary(fresh);
  } catch (error) {
    storageFailure(error);
    try {
      const old = localStorage.getItem("trayform");
      if (old !== null) {
        s = decodeProject(old);
        $("storageWarning").textContent +=
          " Showing an older browser backup that may be out of date.";
      }
    } catch {
      // Leave unreadable data untouched and keep the editor usable.
    }
  } finally {
    document.body.inert = false;
  }
  if (library) {
    activate(library.active);
    $("myProjects").disabled = false;
  } else render();
}
startEditor();
