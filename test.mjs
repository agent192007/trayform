import test from "node:test";
import assert from "node:assert/strict";
import { stl } from "./model.mjs";
import {
  grid,
  defaults,
  fitPreset,
  setFitPreset,
  span,
  resize,
  valid,
  gaps,
  insert,
  size,
  dragEdge,
  moveBin,
  setBin,
  setDrawer,
  control,
  drawerMin,
} from "./layout.mjs";
import { pdf } from "./guide.mjs";
import { bedFit, validBed } from "./bed.mjs";
import { decodeProject, encodeProject } from "./project.mjs";
import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
import { readFileSync } from "node:fs";
function check(bytes, dims) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = v.getUint32(80, true),
    edges = new Map(),
    points = [[], [], []];
  assert.equal(84 + 50 * count, v.byteLength);
  for (let i = 0; i < count; i++) {
    const vector = (j) =>
      [0, 1, 2].map((k) => v.getFloat32(84 + i * 50 + j * 12 + k * 4, true));
    const normal = vector(0);
    assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-5);
    for (let j = 0; j < 3; j++) {
      let p = vector(1 + j),
        q = vector(1 + ((j + 1) % 3));
      p.forEach((c, k) => points[k].push(c));
      let key = p + "|" + q;
      assert(!edges.has(key));
      edges.set(key, true);
    }
  }
  for (let key of edges.keys())
    assert(edges.has(key.split("|").reverse().join("|")));
  points.forEach((a, i) =>
    assert(Math.abs(Math.max(...a) - Math.min(...a) - dims[i]) < 0.0001),
  );
  assert.equal(Math.min(...points[2]), 0);
}
test("STLs have matching reversed edges, unit normals and correct dimensions", () => {
  for (let r of [0.2, 12, 100])
    for (let w of [30, 420]) {
      let s = { ...defaults, w, r };
      for (let b of grid(s)) check(stl(s, b), size(s, b));
    }
});

const referenceFit = { gap: 0.8, margin: 1 };
const referenceDimensions = { w: 609.6, d: 457.2, h: 76.2, ...referenceFit };
function fresh(overrides) {
  const settings = { ...defaults, ...overrides };
  return { ...settings, bins: grid(settings), i: 0 };
}

test("the default drawer is 610 × 460 × 80 mm with a 3 × 2 grid", () => {
  const s = fresh();
  assert.deepEqual([s.w, s.d, s.h], [610, 460, 80]);
  assert.deepEqual([s.cols, s.rows, s.height], [3, 2, 50.8]);
  assert.equal(s.bins.length, 6);
  for (const bin of s.bins) {
    assert.deepEqual(size(s, bin), [203.066667, 229.7, 50.8]);
  }
  assert(valid(s));
  assert.deepEqual(decodeProject(encodeProject(s)), s);
});

test("shared edges stop at corners and continue through T junctions", () => {
  let s = fresh(referenceDimensions);
  setBin(s, "w", 150, true);
  assert.deepEqual(
    s.bins.map((b) => size(s, b)[0]),
    [150, 254, 202, 202, 202, 202],
  );
  setBin(s, "d", 120, true);
  assert.deepEqual(
    s.bins.map((b) => size(s, b)[1]),
    [120, 120, 227.2, 334.4, 334.4, 227.2],
  );
  assert(valid(s));
});
test("drag clamps, snaps and supports alt bypass", () => {
  let s = fresh(referenceDimensions);
  dragEdge(s, "x", 1, -900, false, false);
  assert.equal(size(s, s.bins[0])[0], 22);
  dragEdge(s, "x", 1, 179, false, true);
  assert.equal(size(s, s.bins[0])[0], 202);
  dragEdge(s, "x", 1, -1, false, false);
  assert.equal(size(s, s.bins[0])[0], 201);
  dragEdge(s, "x", 1, 400, true, false);
  assert.equal(size(s, s.bins[0])[0], 202);
  assert.equal(control(s, 0, "w", true).max, 382);
});

function moveFixture(bins) {
  return {
    ...defaults,
    ...referenceFit,
    w: 201.2,
    d: 121.2,
    i: 1,
    bins: bins.map((b, i) => ({
      id: i + 4,
      w: 30,
      d: 30,
      h: defaults.height,
      ...b,
    })),
  };
}

test("moving a bin reaches open space across occupied space and clamps to the drawer", () => {
  const s = moveFixture([
    { x: 2, y: 20, h: 40, custom: true },
    { x: 50, y: 20 },
  ]);
  const original = structuredClone(s);
  assert(valid(s));
  moveBin(s, 0, 83, 0, false);
  assert.deepEqual(s, {
    ...original,
    bins: [{ ...original.bins[0], x: 85 }, original.bins[1]],
  });
  assert(valid(s));

  moveBin(s, 0, 1000, 1000, false);
  assert.deepEqual([s.bins[0].x, s.bins[0].y], [170, 90]);
  assert(valid(s));
});

test("a blocked bin slides along the obstacle and stays put in a full grid", () => {
  const s = moveFixture([
    { x: 0, y: 20 },
    { x: 60, y: 25 },
  ]);
  moveBin(s, 0, 35, 15, false);
  assert.deepEqual([s.bins[0].x, s.bins[0].y], [30, 35]);
  assert(valid(s));

  const full = fresh();
  const original = structuredClone(full);
  moveBin(full, 0, 30, 20, true);
  assert.deepEqual(full, original);
});

test("bin movement snaps to drawer and bin edges, respecting the gap and bypass", () => {
  const original = moveFixture([
    { x: 0, y: 20 },
    { x: 80, y: 10 },
  ]);
  const s = structuredClone(original);
  moveBin(s, 0, 48, -19, false);
  assert.deepEqual([s.bins[0].x, s.bins[0].y], [48, 1]);
  assert(valid(s));

  moveBin(original, 0, 48, -19, true);
  assert.deepEqual([original.bins[0].x, original.bins[0].y], [50, 0]);
  assert.equal(
    original.bins[1].x - original.bins[0].x,
    size(original, original.bins[0])[0] + original.gap,
  );
  assert(valid(original));

  const threshold = moveFixture([
    { x: 0, y: 20 },
    { x: 80, y: 10 },
  ]);
  moveBin(threshold, 0, 47, -17, true);
  assert.deepEqual([threshold.bins[0].x, threshold.bins[0].y], [47, 3]);
  assert(valid(threshold));
});

test("snapping on both axes reaches a tightly packed vacant cell", () => {
  for (const dx of [-1, 1]) {
    for (const dy of [-2, 2]) {
      const s = fresh();
      const [opening] = s.bins.splice(4, 1);
      moveBin(s, 0, opening.x + dx, opening.y + dy, true);
      assert.deepEqual([s.bins[0].x, s.bins[0].y], [opening.x, opening.y]);
      assert(valid(s));
    }
  }
});

test("a blocked drag keeps the last open cell until another drop fits", () => {
  const s = fresh();
  const [opening] = s.bins.splice(4, 1);
  const [next] = s.bins.splice(2, 1);
  const start = s.bins[0];
  let previous = { x: start.x, y: start.y };

  for (const [target, expected] of [
    [{ x: opening.x - 1, y: opening.y - 2 }, opening],
    [{ x: opening.x + 60, y: opening.y - 30 }, opening],
    [next, next],
  ]) {
    const draft = structuredClone(s);
    moveBin(draft, 0, target.x - start.x, target.y - start.y, true, previous);
    previous = { x: draft.bins[0].x, y: draft.bins[0].y };
    assert.deepEqual(previous, { x: expected.x, y: expected.y });
    assert(valid(draft));
  }
});

test("bin movement ignores floating-point noise", () => {
  const s = moveFixture([
    { x: 0, y: 28.5 },
    { x: 80, y: 10 },
  ]);
  const original = structuredClone(s);
  moveBin(s, 0, Number.EPSILON, -Number.EPSILON, true);
  assert.deepEqual(s, original);
  moveBin(s, 0, 1e-9, 20, false);
  assert.equal(s.bins[0].x, original.bins[0].x);
  assert.equal(s.bins[0].y, original.bins[0].y + 20);
  assert(valid(s));
});

test("moving bins recognizes every corner cutout and preserves a moved L", () => {
  for (const right of [false, true]) {
    for (const front of [false, true]) {
      const x = right ? 110 : 70;
      const y = front ? 40 : 0;
      const s = moveFixture([
        { x: 0, y: 0 },
        { x: 70, y: 0, w: 80, d: 80, cut: { w: 40, d: 40, right, front } },
      ]);
      moveBin(s, 0, x, y, false);
      assert.deepEqual([s.bins[0].x, s.bins[0].y], [x, y]);
      assert(valid(s));
      moveBin(s, 0, right ? -5 : 15, 0, false);
      assert.equal(s.bins[0].x, right ? x : x + 10);
      assert(valid(s));
    }
  }

  const s = moveFixture([
    {
      x: 0,
      y: 0,
      w: 80,
      d: 80,
      cut: { w: 40, d: 40, right: true, front: true },
    },
    { x: 140, y: 60 },
  ]);
  const l = s.bins[0];
  const cut = l.cut;
  const original = structuredClone(s);
  moveBin(s, 0, 100, 20, false);
  assert.deepEqual(s, {
    ...original,
    bins: [{ ...original.bins[0], x: 100, y: 20 }, original.bins[1]],
  });
  assert.equal(s.bins[0], l);
  assert.equal(s.bins[0].cut, cut);
  assert(valid(s));
});

test("independent rectangular gaps, square and nested L cutout", () => {
  let s = fresh(referenceDimensions);
  assert.equal(gaps(s).length, 0);
  setBin(s, "w", 100, false);
  let g = gaps(s)[0];
  assert.deepEqual(size(s, g.Rectangle), [101.2, 227.2, 50.8]);
  assert.deepEqual(size(s, g.Square), [101.2, 101.2, 50.8]);
  insert(s, g["L-shaped"]);
  assert(valid(s));
  let hole = gaps(s)[0].Rectangle;
  assert.deepEqual(size(s, hole), [50.2, 113.2, 50.8]);
  insert(s, hole);
  assert(valid(s));
  assert(!gaps(s).length);
  s.bins.splice(1, 1);
  s.bins.splice(3, 1);
  insert(s, gaps(s)[0].Rectangle);
  assert.equal(s.bins.at(-1).id, 2);
});

test("gap choices respect the minimum width for every arm of a new L", () => {
  for (let [width, expected] of [
    [179.3, []],
    [179.2, ["Rectangle", "Square"]],
    [157.2, ["Rectangle", "Square"]],
    [156.4, ["Rectangle", "Square", "L-shaped"]],
  ]) {
    const s = fresh(referenceDimensions);
    setBin(s, "w", width, false);
    assert.deepEqual(
      Object.keys(gaps(s)[0] ?? {}),
      expected,
      `B01 width ${width}`,
    );
  }
});

test("disconnected openings keep distinct sizes and every shape fits", () => {
  const s = fresh(referenceDimensions);
  setBin(s, "w", 100, false);
  s.i = 2;
  setBin(s, "w", 120, false);
  const openings = gaps(s);
  assert.deepEqual(
    openings.map((g) => size(s, g.Rectangle)),
    [
      [101.2, 227.2, 50.8],
      [81.2, 227.2, 50.8],
    ],
  );
  for (const opening of openings)
    for (const bin of Object.values(opening))
      assert(valid({ ...s, bins: [...s.bins, bin] }));
});

test("a stepped opening can fit across several individually shallow strips", () => {
  const s = {
    ...defaults,
    ...referenceFit,
    w: 121.2,
    d: 101.2,
    i: 0,
    bins: [
      [0, 0, 30, 45],
      [30, 0, 90, 25],
      [0, 55, 90, 45],
      [90, 35, 30, 65],
    ].map(([x, y, w, d], i) => ({ id: i + 1, x, y, w, d, h: defaults.height })),
  };
  assert(valid(s));
  const openings = gaps(s);
  assert.deepEqual(
    openings.map((g) => size(s, g.Rectangle)),
    [[59.2, 29.2, 50.8]],
  );
  for (const bin of Object.values(openings[0]))
    assert(valid({ ...s, bins: [...s.bins, bin] }));
});

test("gap proposals fit across nearly coincident fractional edges", () => {
  const s = {
    ...defaults,
    ...referenceFit,
    w: 225.2,
    d: 231.2,
    i: 0,
    bins: [
      { x: 80, y: 0, w: 70, d: 125 },
      { x: 0, y: 50, w: 27, d: 59.99999949 },
      { x: 80, y: 125, w: 110, d: 26.5 },
      {
        x: 27,
        y: 50,
        w: 53,
        d: 60.0000002,
        cut: { right: true, front: true, w: 37, d: 15 },
      },
    ].map((bin, i) => ({ ...bin, id: i + 1, h: defaults.height })),
  };
  assert(valid(s));
  const openings = gaps(s);
  assert(openings.some((g) => g["L-shaped"]));
  for (const opening of openings)
    for (const bin of Object.values(opening))
      assert(valid({ ...s, bins: [...s.bins, bin] }), JSON.stringify(bin));
});

test("moving a shared divider keeps the inner corner of touching L bins anchored", () => {
  const s = fresh(referenceDimensions);
  for (const i of [0, 1]) {
    s.i = i;
    setBin(s, "w", 100, false);
    setBin(s, "d", 100, false);
    insert(s, gaps(s)[0]["L-shaped"]);
  }
  s.i = 6;
  assert.equal(control(s, s.i, "w", true).min, 122.8);
  setBin(s, "w", 160, true);
  assert.deepEqual(
    [0, 1, 6, 7].map((i) => size(s, s.bins[i])[0]),
    [100, 142, 160, 244],
  );
  assert(valid(s));
  assert.deepEqual(gaps(s), []);
});

test("project files preserve editable layouts, nested cutouts and selection", () => {
  const s = fresh(referenceDimensions);
  setBin(s, "w", 100, false);
  insert(s, gaps(s)[0]["L-shaped"]);
  setBin(s, "h", 40);
  insert(s, gaps(s)[0].Rectangle);

  const text = encodeProject(s);
  assert.deepEqual(JSON.parse(text), {
    format: "trayform",
    version: 1,
    layout: s,
  });
  assert.deepEqual(decodeProject(text), s);
  assert.deepEqual(decodeProject(JSON.stringify(s)), s);
  const empty = { ...s, bins: [], i: 0 };
  assert.deepEqual(decodeProject(encodeProject(empty)), empty);
});

test("older autosaves preserve drawer dimensions and restore the original margin, bin IDs and custom heights", () => {
  const s = fresh({ ...referenceDimensions, gap: 0.2, margin: 0.1 });
  s.i = 3;
  setBin(s, "h", 40);
  const { margin, ...legacy } = s;
  legacy.bins = s.bins.map(({ id, custom, ...b }) => b);

  const restored = decodeProject("\uFEFF" + JSON.stringify(legacy));
  assert.deepEqual(restored, s);
  assert.deepEqual(decodeProject(encodeProject(restored)), s);
});

test("invalid project types, ranges, IDs, selection and geometry are rejected", () => {
  assert.throws(() => decodeProject("{"), /valid JSON/);
  assert.throws(() => decodeProject("[]"), /Trayform layout/);
  assert.throws(
    () => decodeProject('{"format":"other","version":1}'),
    /Trayform project/,
  );
  assert.throws(
    () => decodeProject('{"format":"trayform","version":2}'),
    /unsupported/,
  );
  assert.throws(
    () =>
      decodeProject(
        encodeProject(fresh()).replace(`"w": ${defaults.w},`, '"w": 1e400,'),
      ),
    /drawer width/,
  );

  const invalidLayouts = [
    [{ margin: undefined }, /drawer walls/],
    [{ margin: 0.09 }, /drawer walls/],
    [{ gap: 0.09 }, /gap between bins/],
    [{ customFit: "true" }, /custom fit/],
    [{ wall: -1 }, /wall thickness/],
    [{ rows: 2.5 }, /row count/],
    [{ height: defaults.h }, /default bin height/],
    [{ bins: {} }, /bin list/],
    [{ bins: [null] }, /Bin 1 is invalid/],
    [{ i: -1 }, /selected bin/],
    [{ i: 6 }, /selected bin/],
  ];
  for (const [changes, expected] of invalidLayouts)
    assert.throws(
      () => decodeProject(encodeProject({ ...fresh(), ...changes })),
      expected,
    );

  const cut = { w: 10, d: 12, right: true, front: false };
  const invalidBins = [
    [{ id: "1" }, /invalid ID/],
    [{ id: 1 }, /repeats an existing bin ID/],
    [{ x: "0" }, /footprint/],
    [{ w: 2000 }, /footprint/],
    [{ h: 500 }, /invalid height/],
    [{ custom: "false" }, /custom height/],
    [{ cut: { ...cut, right: 1 } }, /corner cutout/],
    [{ cut: { ...cut, d: 0.5 } }, /corner cutout/],
    [{ cut: { ...cut, w: 201 } }, /cutout/],
    [{ x: 0 }, /overlapping/],
  ];
  for (const [changes, expected] of invalidBins) {
    const s = fresh();
    s.bins[1] = { ...s.bins[1], ...changes };
    assert.throws(() => decodeProject(encodeProject(s)), expected);
  }
});

test("project import discards fields outside the layout format", () => {
  const s = fresh();
  setBin(s, "w", 100, false);
  insert(s, gaps(s)[0]["L-shaped"]);
  const text = encodeProject(s)
    .replace('"margin":', '"__proto__":{"polluted":true},"margin":')
    .replace('"id": 1', '"used":true,"id": 1')
    .replace('"right":', '"extra":true,"right":');
  assert.deepEqual(decodeProject(text), s);
});

test("all four L orientations fit a corner bin and export as closed meshes", () => {
  for (let i of [0, 2, 3, 5]) {
    let s = fresh(referenceDimensions);
    s.i = i;
    setBin(s, "w", 100, false);
    setBin(s, "d", 100, false);
    let g = gaps(s)[0];
    assert.deepEqual(size(s, g.Rectangle), [202, 126.4, 50.8]);
    insert(s, g["L-shaped"]);
    assert(valid(s));
    let b = s.bins[s.i];
    for (let r of [5, 12, 30]) {
      s.r = r;
      check(stl(s, b), size(s, b));
    }
  }
});
test("fit allowances scale layout, minimum size and height", () => {
  let s = fresh(referenceDimensions);
  assert.equal(drawerMin(s, "w").toFixed(1), "69.6");
  setDrawer(s, "margin", 2);
  setDrawer(s, "gap", 1.5);
  setDrawer(s, "w", 420);
  setDrawer(s, "h", 35);
  assert.deepEqual(size(s, s.bins[0]), [137.666667, 225.85, 34]);
  assert(valid(s));
  s.bins = [];
  insert(s, gaps(s)[0].Rectangle);
  assert(valid(s));
  assert.equal(s.bins[0].id, 1);
});
test("fit presets resize the existing arrangement and preserve printable cutouts", () => {
  const s = fresh(referenceDimensions);
  setBin(s, "w", 100, false);
  insert(s, gaps(s)[0]["L-shaped"]);
  setBin(s, "h", 40);
  setDrawer(s, "wall", 2.4);
  setDrawer(s, "base", 2.6);
  assert.equal(fitPreset(s), "custom");
  assert.deepEqual(decodeProject(encodeProject(s)), s);

  for (const [name, clearance] of [
    ["snug", 0.1],
    ["standard", 0.2],
    ["loose", 0.4],
  ]) {
    const next = structuredClone(s);
    setFitPreset(next, name);
    assert.equal(fitPreset(next), name);
    assert.deepEqual(
      [next.margin, next.gap, next.wall, next.base],
      [clearance, clearance, 2, 2],
    );
    assert.deepEqual([next.w, next.d, next.h, next.i], [s.w, s.d, s.h, s.i]);
    assert(valid(next));
    assert.deepEqual(decodeProject(encodeProject(next)), next);
    for (const [i, bin] of next.bins.entries()) {
      const old = s.bins[i];
      assert.deepEqual([bin.id, bin.h, bin.custom], [old.id, old.h, old.custom]);
      for (const [dim, pos] of [
        ["w", "x"],
        ["d", "y"],
      ]) {
        const ratio = span(next, dim) / span(s, dim);
        assert.equal(bin[dim], old[dim] * ratio);
        assert.equal(bin[pos], old[pos] * ratio);
        if (old.cut) assert.equal(bin.cut[dim], old.cut[dim] * ratio);
      }
      check(stl(next, bin), size(next, bin));
    }
  }
});
test("an explicit custom fit survives round trips without changing dimensions", () => {
  const s = fresh();
  const before = structuredClone(s);
  assert.equal(fitPreset(s), "standard");
  setFitPreset(s, "custom");
  assert.deepEqual(s, { ...before, customFit: true });
  assert.equal(fitPreset(decodeProject(encodeProject(s))), "custom");
  setFitPreset(s, "standard");
  assert.equal(fitPreset(s), "standard");
  assert.deepEqual(s, before);
});
test("a preset that leaves too little room for bins is invalid", () => {
  const s = fresh({ w: 44.3, cols: 2, rows: 1, gap: 0.1, margin: 0.1 });
  const next = structuredClone(s);
  setFitPreset(next, "loose");
  assert.equal(size(s, s.bins[0])[0], 22);
  assert(valid(s));
  assert(!valid(next));
});
test("bed fit uses actual outside dimensions and checks both orientations", () => {
  const s = fresh(referenceDimensions);
  const b = s.bins[0];
  assert.equal(bedFit(s, b), "fits");
  assert.equal(bedFit(s, b, { w: 202, d: 227.2 }), "fits");
  assert.equal(bedFit(s, b, { w: 227.2, d: 202 }), "rotate");
  assert.equal(bedFit(s, b, { w: 227.19, d: 202 }), "oversize");
  assert(validBed({ w: 250, d: 210 }));
  for (const w of [0, NaN, Infinity, "250", 10001]) {
    assert.equal(validBed({ w, d: 210 }), false);
  }
});
test("PDF guide and kit", async () => {
  let s = fresh();
  s.bins = grid({ ...s, cols: 8, rows: 8 });
  let doc = await PDFDocument.load(await pdf(s));
  assert(doc.getPageCount() > 1);
  if (process.env.KIT) {
    let files = unzipSync(readFileSync(process.env.KIT));
    assert(files["Guide.html"]);
    assert((await PDFDocument.load(files["Guide.pdf"])).getPageCount());
    for (let [filename, bytes] of Object.entries(files))
      if (filename.endsWith(".stl")) {
        let row = new TextDecoder()
          .decode(files["Guide.html"])
          .split(filename)[1]
          .split("mm")[0]
          .trim();
        check(bytes, row.split(" × ").map(Number));
      }
  }
});

test("repeated drags and nested placement keep every proposal within bounds", () => {
  let seed = 38201;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let j = 0; j < 120; j++) {
    let s = fresh();
    for (let i = 0; i < 12; i++) {
      s.i = Math.floor(random() * s.bins.length);
      dragEdge(
        s,
        random() < 0.5 ? "x" : "y",
        Math.round(random()),
        random() * 150 - 75,
        random() < 0.5,
        false,
      );
      assert(valid(s), JSON.stringify({ j, i, s }));
      let gs = gaps(s);
      for (let g of gs)
        for (let b of Object.values(g))
          assert(
            valid({ ...s, bins: [...s.bins, b] }),
            JSON.stringify({ b, s }),
          );
      if (gs.length && random() < 0.25) {
        let g = gs[0];
        insert(s, g["L-shaped"] || g.Rectangle);
      }
    }
  }
});
