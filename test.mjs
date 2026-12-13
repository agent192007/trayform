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
