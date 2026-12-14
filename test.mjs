import test from "node:test";
import assert from "node:assert/strict";
import { stl } from "./model.mjs";
import {
  grid,
  defaults,
  resize,
  valid,
  gaps,
  insert,
  size,
  dragEdge,
  setBin,
  setDrawer,
  control,
  drawerMin,
} from "./layout.mjs";
import { pdf } from "./guide.mjs";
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

const fresh = () => ({ ...defaults, bins: grid(defaults), i: 0 });
test("shared edges stop at corners and continue through T junctions", () => {
  let s = fresh();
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
  let s = fresh();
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
test("independent rectangular gaps, square and nested L cutout", () => {
  let s = fresh();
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

test("project files preserve editable layouts, nested cutouts and selection", () => {
  const s = fresh();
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

test("older autosaves restore the original margin, bin IDs and custom heights", () => {
  const dimensions = { ...defaults, gap: 0.2, margin: 0.1 };
  const s = { ...dimensions, bins: grid(dimensions), i: 3 };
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
    () => decodeProject(encodeProject(fresh()).replace("609.6", "1e400")),
    /drawer width/,
  );

  const invalidLayouts = [
    [{ margin: undefined }, /drawer walls/],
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
    let s = fresh();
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
  let s = fresh();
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
