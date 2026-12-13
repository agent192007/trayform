import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  ShapeUtils,
  Vector2,
} from "three";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { size } from "./layout.mjs";

// CCW corners, including the re-entrant corner of an L. The notch includes
// the clearance around the neighboring bin on both inset faces.
export function outline(s, b) {
  let [w, d] = size(s, b),
    c = b.cut,
    x = w / 2,
    y = d / 2;
  let points = c
    ? [
        [-x, -y],
        [x - c.w, -y],
        [x - c.w, c.d - y],
        [x, c.d - y],
        [x, y],
        [-x, y],
      ]
    : [
        [-x, -y],
        [x, -y],
        [x, y],
        [-x, y],
      ];
  if (c) {
    if (!c.front) points = points.map(([x, y]) => [x, -y]).reverse();
    if (!c.right) points = points.map(([x, y]) => [-x, y]).reverse();
  }
  return points;
}
export function geometry(s, b) {
  let [w, d, h] = size(s, b),
    c = b.cut,
    corners = outline(s, b);
  let maxRadius = Math.min((w - (c?.w || 0)) / 2, (d - (c?.d || 0)) / 2) - 0.02;
  let p = [],
    idx = [],
    colors = [];
  function ring(inset, z, shade) {
    let pts = [];
    for (let i = 0; i < corners.length; i++) {
      let n = corners.length,
        [x, y] = corners[i],
        prev = corners[(i + n - 1) % n],
        next = corners[(i + 1) % n];
      let ax = Math.sign(prev[0] - x),
        ay = Math.sign(prev[1] - y),
        bx = Math.sign(next[0] - x),
        by = Math.sign(next[1] - y);
      let turn = ay * bx - ax * by;
      let cap =
        Math.min(
          Math.hypot(x - prev[0], y - prev[1]),
          Math.hypot(x - next[0], y - next[1]),
        ) - 0.35;
      let r =
        turn < 0
          ? 0.2 + inset
          : Math.max(0.15, Math.min(s.r, maxRadius, cap) - inset);
      let cx = x + (ax + bx) * (turn * inset + r),
        cy = y + (ay + by) * (turn * inset + r);
      let start = Math.atan2(-by, -bx);
      for (let j = 0; j <= 12; j++) {
        let t = start + (turn * Math.PI * j) / 24;
        let u = cx + r * Math.cos(t),
          v = cy + r * Math.sin(t);
        pts.push(new Vector2(u, v));
        p.push(u, v, z);
        colors.push(shade, shade, shade);
      }
    }
    return pts;
  }
  let bottom = ring(0, 0, 0.74);
  ring(0, h, 1);
  ring(s.wall, h, 1);
  let floor = ring(s.wall, s.base, 0.68),
    n = bottom.length;
  for (let [i, j, k] of ShapeUtils.triangulateShape(bottom, []))
    idx.push(k, j, i);
  for (let [i, j, k] of ShapeUtils.triangulateShape(floor, []))
    idx.push(3 * n + i, 3 * n + j, 3 * n + k);
  for (let i = 0; i < n; i++) {
    let j = (i + 1) % n;
    for (let k = 0; k < 3; k++) {
      let a = k * n + i,
        b = k * n + j;
      idx.push(a, b, b + n, a, b + n, a + n);
    }
  }
  let g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.setIndex(idx);
  return g;
}
export function stl(s, b) {
  let g = geometry(s, b),
    data = new STLExporter().parse(new Mesh(g), { binary: true });
  g.dispose();
  return new Uint8Array(data.buffer);
}
