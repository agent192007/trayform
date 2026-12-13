// Coordinates include half the bin gap. origin is the back left of the usable area.
export const defaults = {
  w: 609.6,
  d: 457.2,
  h: 76.2,
  cols: 3,
  rows: 2,
  height: 50.8,
  r: 12,
  wall: 2,
  base: 2,
  gap: 0.8,
  margin: 1,
};
const eps = 1e-6;
export const round = (x) => +x.toFixed(6),
  clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const offset = (s) => s.margin - s.gap / 2,
  span = (s, k) => s[k] - 2 * offset(s);
export const size = (s, b) => [round(b.w - s.gap), round(b.d - s.gap), b.h];
export const label = (b) => "B" + String(b.id).padStart(2, "0");
export const minH = (s) => Math.max(8, s.base + 1);
export const minSide = (s) => Math.max(22, 2 * s.wall + 4);
const minimum = (s, b, k) =>
  s.gap + Math.max(minSide(s), b.cut ? b.cut[k] + 2 * s.wall + 3.2 : 0);
export function grid(s) {
  const w = span(s, "w") / s.cols,
    d = span(s, "d") / s.rows;
  return Array.from({ length: s.cols * s.rows }, (_, i) => {
    let prev = s.bins?.find((b) => b.id === i + 1);
    return {
      id: i + 1,
      x: (i % s.cols) * w,
      y: Math.floor(i / s.cols) * d,
      w,
      d,
      h: prev?.custom ? prev.h : s.height,
      custom: !!prev?.custom,
    };
  });
}
export function drawerMin(s, k) {
  if (k === "h") return Math.max(10, minH(s) + 1);
  return Math.max(
    40,
    ...s.bins.map(
      (b) => (minimum(s, b, k) * span(s, k)) / b[k] + 2 * offset(s),
    ),
  );
}
export function setDrawer(s, k, v) {
  const old = { ...s };
  s[k] = v;
  if (k === "h") {
    s.height = Math.min(s.height, v - 1);
    for (let b of s.bins) b.h = Math.min(b.h, v - 1);
    return;
  }
  for (let dim of ["w", "d"]) {
    let ratio = span(s, dim) / span(old, dim);
    for (let b of s.bins) {
      b[dim] *= ratio;
      b[dim === "w" ? "x" : "y"] *= ratio;
      if (b.cut) b.cut[dim] *= ratio;
    }
  }
}
// A corner cutout splits an L into two non-overlapping rectangles.
export function parts(b) {
  const { x, y, w, d, cut: c } = b;
  if (!c) return [b];
  return [
    { x, y: y + (c.front ? 0 : c.d), w, d: d - c.d },
    {
      x: x + (c.right ? 0 : c.w),
      y: y + (c.front ? d - c.d : 0),
      w: w - c.w,
      d: c.d,
    },
  ];
}
export function center(b) {
  const p = parts(b).sort((a, b) => b.w * b.d - a.w * a.d)[0];
  return [p.x + p.w / 2 - b.x, p.y + p.d / 2 - b.y];
}
const overlaps = (x, w, y, d) => Math.min(x + w, y + d) - Math.max(x, y) > eps;
const touches = (a, b) =>
  overlaps(a.x, a.w, b.x, b.w) && overlaps(a.y, a.d, b.y, b.d);
export function valid(s) {
  if (s.height < minH(s) || s.height > s.h - 1) return false;
  let occupied = [];
  for (let b of s.bins) {
    if (!(
      b.x >= -eps &&
      b.y >= -eps &&
      b.x + b.w <= span(s, "w") + eps &&
      b.y + b.d <= span(s, "d") + eps &&
      b.h <= s.h - 1 + eps &&
      b.h >= minH(s) &&
      b.w >= minimum(s, b, "w") - eps &&
      b.d >= minimum(s, b, "d") - eps
    ))
      return false;
    if (b.cut && Math.min(b.cut.w, b.cut.d) < 1) return false;
    occupied.push(...parts(b));
  }
  occupied.sort((a, b) => a.x - b.x);
  for (let i = 0; i < occupied.length; i++)
    for (
      let j = i + 1;
      j < occupied.length &&
      occupied[j].x < occupied[i].x + occupied[i].w - eps;
      j++
    )
      if (touches(occupied[i], occupied[j])) return false;
  return true;
}
const dim = (a) => (a === "x" ? "w" : "d");
export function edge(b, axis, end) {
  let k = dim(axis),
    other = axis === "x" ? "y" : "x",
    o = dim(other),
    line = b[axis] + end * b[k];
  let spans = parts(b).filter(
    (p) => Math.abs(p[axis] + end * p[k] - line) < eps,
  );
  let start = Math.min(...spans.map((p) => p[other])),
    stop = Math.max(...spans.map((p) => p[other] + p[o]));
  return { b, end, line, start, length: stop - start };
}
// Propagate only across the divider, never between bins touching at a point.
export function divider(s, i, axis, end, shared) {
  let first = edge(s.bins[i], axis, +end),
    group = [first];
  if (!shared) return group;
  let candidates = [];
  for (let b of s.bins)
    if (b !== first.b)
      for (let side of [0, 1]) {
        if (Math.abs(b[axis] + side * b[dim(axis)] - first.line) < eps)
          candidates.push(edge(b, axis, side));
      }
  for (let a of group)
    for (let b of candidates) {
      if (
        b.end !== a.end &&
        !group.includes(b) &&
        overlaps(a.start, a.length, b.start, b.length)
      )
        group.push(b);
    }
  return group;
}
function move(group, axis, delta) {
  for (let { b, end } of group) {
    if (!end) b[axis] += delta;
    b[dim(axis)] += end ? delta : -delta;
  }
}
export function resize(s, i, axis, end, delta, shared) {
  move(divider(s, i, axis, end, shared), axis, delta);
}
export function limits(s, i, axis, end, shared) {
  let group = divider(s, i, axis, end, shared),
    k = dim(axis),
    line = group[0].line;
  let low = -line,
    high = span(s, k) - line;
  for (let { b, end } of group) {
    let slack = Math.max(0, b[k] - minimum(s, b, k));
    if (end) low = Math.max(low, -slack);
    else high = Math.min(high, slack);
  }
  const other = axis === "x" ? "y" : "x",
    o = dim(other);
  const moving = new Set(group.map((e) => e.b));
  const fixed = s.bins.filter((b) => !moving.has(b)).flatMap(parts);
  for (let e of group)
    for (let p of fixed) {
      if (!overlaps(e.start, e.length, p[other], p[o])) continue;
      if (e.end && p[axis] >= line - eps) high = Math.min(high, p[axis] - line);
      if (!e.end && p[axis] + p[k] <= line + eps)
        low = Math.max(low, p[axis] + p[k] - line);
    }
  // A moving notch can hit a stationary bin inside the cutout.
  if (group.some((e) => e.b.cut)) {
    function fit(value) {
      const fits = (d) => {
        const copies = group.map((e) => ({ ...e, b: { ...e.b } }));
        move(copies, axis, d);
        const obstacles = [...fixed];
        for (let e of copies) {
          for (let p of parts(e.b)) {
            if (obstacles.some((q) => touches(p, q))) return false;
            obstacles.push(p);
          }
        }
        return true;
      };
      if (fits(value)) return value;
      let left = 0,
        right = value;
      for (let j = 0; j < 36; j++) {
        let mid = (left + right) / 2;
        if (fits(mid)) left = mid;
        else right = mid;
      }
      return Math.sign(left) * Math.max(0, Math.abs(left) - eps);
    }
    low = fit(low);
    high = fit(high);
  }
  return {
    low: Math.min(low, 0),
    high: Math.max(high, 0),
    line,
    linked: group.length > 1,
  };
}
export function control(s, i, k, shared) {
  if (k === "h") return { min: minH(s), max: s.h - 1 };
  let axis = k === "w" ? "x" : "y",
    b = s.bins[i],
    v = b[k] - s.gap;
  let right = limits(s, i, axis, 1, shared),
    left = limits(s, i, axis, 0, shared);
  let end = right.high >= -left.low - eps;
  if (right.high < eps && -left.low < eps)
    end = b[axis] + b[k] < span(s, k) - eps || b[axis] < eps;
  return {
    axis,
    end: +end,
    min: round(v + (end ? right.low : -left.high)),
    max: round(v + (end ? right.high : -left.low)),
  };
}
export function setBin(s, k, value, shared) {
  let b = s.bins[s.i],
    c = control(s, s.i, k, shared);
  value = clamp(value, c.min, c.max);
  if (k === "h") {
    b.h = value;
    b.custom = Math.abs(value - s.height) > eps;
  } else
    resize(
      s,
      s.i,
      c.axis,
      c.end,
      (c.end ? 1 : -1) * (value + s.gap - b[k]),
      shared,
    );
}
export function dragEdge(s, axis, end, delta, shared, snap) {
  let { low, high, line } = limits(s, s.i, axis, end, shared);
  delta = clamp(+delta.toFixed(2), low, high);
  if (snap) {
    let k = dim(axis),
      distance = 3,
      target = delta;
    for (let point of [
      0,
      span(s, k),
      ...s.bins.flatMap(parts).flatMap((b) => [b[axis], b[axis] + b[k]]),
    ]) {
      let d = Math.abs(point - line - delta);
      if (
        d < distance &&
        point - line >= low - eps &&
        point - line <= high + eps
      ) {
        distance = d;
        target = point - line;
      }
    }
    delta = target;
  }
  resize(s, s.i, axis, end, delta, shared);
}
// Sweep across the free area. Join matching horizontal runs, then combine
// adjacent strips into an L when their left or right endpoints coincide.
export function gaps(s) {
  const occupied = s.bins.flatMap(parts);
  const ys = [
    ...new Set(
      [0, span(s, "d"), ...occupied.flatMap((p) => [p.y, p.y + p.d])].map(
        round,
      ),
    ),
  ].sort((a, b) => a - b);
  let strips = [];
  for (let j = 1; j < ys.length; j++) {
    let y = ys[j - 1],
      d = ys[j] - y,
      x = 0;
    if (d <= eps) continue;
    let row = occupied
      .filter((p) => overlaps(p.y, p.d, y, d))
      .sort((a, b) => a.x - b.x);
    for (let p of [...row, { x: span(s, "w"), w: 0 }]) {
      if (p.x - x > eps) {
        let w = p.x - x,
          prev = strips.find(
            (a) =>
              Math.abs(a.y + a.d - y) < eps &&
              Math.abs(a.x - x) < eps &&
              Math.abs(a.w - w) < eps,
          );
        if (prev) prev.d += d;
        else strips.push({ x, y, w, d, h: s.height });
      }
      x = Math.max(x, p.x + p.w);
    }
  }
  let results = [],
    min = minSide(s) + s.gap - eps;
  function options(rect, l) {
    if (Math.min(rect.w, rect.d) < min) return;
    let side = Math.min(rect.w, rect.d);
    let square = { ...rect, w: side, d: side };
    let corner = l || {
      ...rect,
      cut: { right: true, front: true, w: rect.w / 2, d: rect.d / 2 },
    };
    let entry = { Rectangle: rect, Square: square };
    if (
      corner.w >= minimum(s, corner, "w") - eps &&
      corner.d >= minimum(s, corner, "d") - eps &&
      Math.min(corner.cut.w, corner.cut.d) >= 1
    )
      entry["L-shaped"] = corner;
    results.push(entry);
  }
  for (let a of strips) {
    if (a.used) continue;
    let b = strips.find(
      (b) =>
        !b.used &&
        Math.abs(a.y + a.d - b.y) < eps &&
        (Math.abs(a.x - b.x) < eps || Math.abs(a.x + a.w - b.x - b.w) < eps),
    );
    if (!b) {
      options(a);
      continue;
    }
    let [wide, narrow] = a.w > b.w ? [a, b] : [b, a];
    let long = { ...narrow, y: a.y, d: a.d + b.d };
    let l = {
      ...wide,
      y: a.y,
      d: a.d + b.d,
      cut: {
        right: Math.abs(a.x - b.x) < eps,
        front: narrow === b,
        w: wide.w - narrow.w,
        d: narrow.d,
      },
    };
    if (narrow.w < min || wide.d < min) {
      if (narrow.w >= min) {
        options(long);
        b.used = true;
      } else options(a);
      continue;
    }
    options(wide.w * wide.d >= long.w * long.d ? wide : long, l);
    b.used = true;
  }
  return results;
}
export function insert(s, bin) {
  let id = 1,
    used = new Set(s.bins.map((b) => b.id));
  while (used.has(id)) id++;
  s.i = s.bins.length;
  s.bins.push({ ...structuredClone(bin), id });
}
