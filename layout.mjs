// Coordinates include half the bin gap. origin is the back left of the usable area.
export const minClearance = 0.1;
export const fitPresets = {
  snug: { margin: 0.1, gap: 0.1, wall: 2, base: 2 },
  standard: { margin: 0.2, gap: 0.2, wall: 2, base: 2 },
  loose: { margin: 0.4, gap: 0.4, wall: 2, base: 2 },
};
export const defaults = {
  w: 610,
  d: 460,
  h: 80,
  cols: 3,
  rows: 2,
  height: 50.8,
  r: 12,
  ...fitPresets.standard,
};
const eps = 1e-6;
const snapDistance = 3;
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
  scaleFootprints(s, old);
}
function scaleFootprints(s, old) {
  for (const dim of ["w", "d"]) {
    const ratio = span(s, dim) / span(old, dim);
    for (const b of s.bins) {
      b[dim] *= ratio;
      b[dim === "w" ? "x" : "y"] *= ratio;
      if (b.cut) b.cut[dim] *= ratio;
    }
  }
}
export function fitPreset(s) {
  if (s.customFit) return "custom";
  for (const [name, settings] of Object.entries(fitPresets)) {
    if (Object.entries(settings).every(([key, value]) => s[key] === value))
      return name;
  }
  return "custom";
}
export function setFitPreset(s, key) {
  if (key === "custom") {
    s.customFit = true;
  } else if (Object.hasOwn(fitPresets, key)) {
    const old = { ...s };
    Object.assign(s, fitPresets[key]);
    delete s.customFit;
    scaleFootprints(s, old);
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
export function binWithinLayout(s, b) {
  return (
    b.x >= -eps &&
    b.y >= -eps &&
    b.x + b.w <= span(s, "w") + eps &&
    b.y + b.d <= span(s, "d") + eps &&
    b.h <= s.h - 1 + eps &&
    b.h >= minH(s) &&
    b.w >= minimum(s, b, "w") - eps &&
    b.d >= minimum(s, b, "d") - eps &&
    !(b.cut && Math.min(b.cut.w, b.cut.d) < 1)
  );
}
export function valid(s) {
  if (s.height < minH(s) || s.height > s.h - 1) return false;
  let occupied = [];
  for (let b of s.bins) {
    if (!binWithinLayout(s, b)) return false;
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
    const k = dim(axis);
    const change = end ? delta : -delta;
    if (!end) b[axis] += delta;
    b[k] += change;
    // Keep the inner corner fixed when moving the outer edge on the cutout side.
    if (cutAtEdge(b, axis, end)) b.cut[k] += change;
  }
}
function cutAtEdge(b, axis, end) {
  return b.cut && b.cut[axis === "x" ? "right" : "front"] === Boolean(end);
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
    // Existing projects can have narrower arms. Allow growing them while
    // keeping each new arm at least as wide as a printable bin.
    const possible = cutAtEdge(b, axis, end)
      ? Math.min(b[k] - minSide(s) - s.gap, b.cut[k] - 1)
      : b[k] - (b.cut?.[k] ?? 0) - minSide(s) - s.gap;
    const slack = Math.max(0, possible);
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
  } else {
    const { low, high } = limits(s, s.i, c.axis, c.end, shared);
    resize(
      s,
      s.i,
      c.axis,
      c.end,
      clamp((c.end ? 1 : -1) * (value + s.gap - b[k]), low, high),
      shared,
    );
  }
}
export function dragEdge(s, axis, end, delta, shared, snap) {
  let { low, high, line } = limits(s, s.i, axis, end, shared);
  delta = clamp(+delta.toFixed(2), low, high);
  if (snap) {
    let k = dim(axis),
      distance = snapDistance,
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
    delta = clamp(target, low, high);
  }
  resize(s, s.i, axis, end, delta, shared);
}

// A pair of footprint rectangles overlaps when the moving bin's origin is
// inside this rectangle. L-shaped cutouts stay open because we use parts().
function moveObstacles(footprint, fixed) {
  return footprint.flatMap((part) =>
    fixed.map((p) => ({
      left: p.x - part.x - part.w,
      right: p.x + p.w - part.x,
      back: p.y - part.y - part.d,
      front: p.y + p.d - part.y,
    })),
  );
}

const inside = (value, low, high) => value > low + eps && value < high - eps;

function crossing(origin, delta, low, high) {
  if (delta === 0)
    return inside(origin, low, high) ? [-Infinity, Infinity] : null;
  const a = (low - origin) / delta,
    b = (high - origin) / delta;
  return [Math.min(a, b), Math.max(a, b)];
}

function backtrack(target, toward, obstacles) {
  const dx = toward.x - target.x,
    dy = toward.y - target.y;
  const ranges = [];
  for (const { left, right, back, front } of obstacles) {
    const x = crossing(target.x, dx, left, right);
    const y = crossing(target.y, dy, back, front);
    if (!x || !y) continue;
    const start = Math.max(x[0], y[0]),
      end = Math.min(x[1], y[1]);
    if (start < end && end > 0 && start < 1) ranges.push([start, end]);
  }

  // Find the first open position along the line back from the requested drop.
  // A shared boundary between two intervals is itself a valid position.
  ranges.sort(([a], [b]) => a - b);
  let t = 0;
  for (const [start, end] of ranges) {
    if (t <= start) break;
    t = Math.max(t, end);
  }
  if (t > 1) return null;
  return { x: target.x + t * dx, y: target.y + t * dy };
}

function snapCoordinates(s, axis, origin, upper, footprint, fixed) {
  const k = dim(axis);
  const points = [
    0,
    span(s, k),
    ...fixed.flatMap((p) => [p[axis], p[axis] + p[k]]),
  ];
  const candidates = new Set();
  for (const part of footprint)
    for (const edge of [part[axis], part[axis] + part[k]])
      for (const point of points) {
        const coordinate = point - edge;
        if (
          Math.abs(coordinate - origin) < snapDistance &&
          coordinate >= 0 &&
          coordinate <= upper
        )
          candidates.add(coordinate);
      }
  return [...candidates].sort(
    (a, b) => Math.abs(a - origin) - Math.abs(b - origin),
  );
}

function closestSnap(position, pairs, fits) {
  let best = null;
  let distance = Infinity;
  for (const [xs, ys] of pairs)
    for (const x of xs) {
      const horizontal = (x - position.x) ** 2;
      if (horizontal >= distance) break;
      for (const y of ys) {
        const score = horizontal + (y - position.y) ** 2;
        if (score >= distance) break;
        if (fits({ x, y })) {
          distance = score;
          best = { x, y };
          break;
        }
      }
    }
  return best;
}

export function moveBin(s, i, dx, dy, snap, previous) {
  const bin = s.bins[i];
  if (!bin || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const maxX = Math.max(0, span(s, "w") - bin.w),
    maxY = Math.max(0, span(s, "d") - bin.d);
  const target = {
    x: clamp(bin.x + dx, 0, maxX),
    y: clamp(bin.y + dy, 0, maxY),
  };
  const unchanged = (position) =>
    Math.abs(position.x - bin.x) <= eps && Math.abs(position.y - bin.y) <= eps;
  if (unchanged(target)) return;

  // Pointer deltas are relative to the drag start. Resolve collisions from
  // the last valid preview so an overshoot cannot send the bin back there.
  const anchor = previous ?? bin;

  const fixed = s.bins.filter((_, j) => j !== i).flatMap(parts);
  const footprint = parts({ ...bin, x: 0, y: 0 });
  const obstacles = moveObstacles(footprint, fixed);
  const fits = ({ x, y }) =>
    !obstacles.some(
      ({ left, right, back, front }) =>
        inside(x, left, right) && inside(y, back, front),
    );
  function snapped(position) {
    if (!snap) return null;
    const xs = snapCoordinates(s, "x", position.x, maxX, footprint, fixed);
    const ys = snapCoordinates(s, "y", position.y, maxY, footprint, fixed);
    return (
      closestSnap(position, [[xs, ys]], fits) ??
      closestSnap(
        position,
        [
          [xs, [position.y]],
          [[position.x], ys],
        ],
        fits,
      )
    );
  }

  // Both axes can require snapping to fit a tightly packed opening.
  let position = snapped(target);
  if (!position && fits(target)) position = target;
  if (!position) {
    // Try sliding along either axis first, then back along the drag direction.
    // Keep the nearest valid result without going beyond the requested drop.
    position = { x: anchor.x, y: anchor.y };
    let nearest = Math.hypot(target.x - anchor.x, target.y - anchor.y);
    for (const toward of [
      { x: anchor.x, y: target.y },
      { x: target.x, y: anchor.y },
      anchor,
    ]) {
      const candidate = backtrack(target, toward, obstacles);
      if (!candidate || !fits(candidate)) continue;
      const distance = Math.hypot(
        target.x - candidate.x,
        target.y - candidate.y,
      );
      if (distance < nearest) {
        position = candidate;
        nearest = distance;
      }
    }
    if (Math.hypot(position.x - anchor.x, position.y - anchor.y) <= eps)
      position = anchor;
    else position = snapped(position) ?? position;
  }
  if (unchanged(position)) return;

  const stable = {
    x: Math.abs(position.x - bin.x) <= eps ? bin.x : position.x,
    y: Math.abs(position.y - bin.y) <= eps ? bin.y : position.y,
  };
  if (fits(stable)) position = stable;
  bin.x = position.x;
  bin.y = position.y;
}

// Sweep across the free area and join matching horizontal runs. Use exact
// boundaries so a thin slice never shifts the start or end of a proposal.
export function gaps(s) {
  const occupied = s.bins.flatMap(parts);
  const width = span(s, "w");
  const depth = span(s, "d");
  const ys = [
    ...new Set(
      [0, depth, ...occupied.flatMap((p) => [p.y, p.y + p.d])].map((y) =>
        clamp(y, 0, depth),
      ),
    ),
  ].sort((a, b) => a - b);
  const strips = [];
  let previous = new Map();
  for (let j = 1; j < ys.length; j++) {
    const y = ys[j - 1],
      stop = ys[j],
      current = new Map();
    const row = occupied
      .filter((p) => p.y < stop && p.y + p.d > y)
      .sort((a, b) => a.x - b.x);
    let x = 0;
    for (const p of [...row, { x: width, w: 0 }]) {
      const right = p.x;
      if (right - x > eps) {
        const key = [x, right].join(",");
        const strip = previous.get(key) ?? { x, y, right };
        if (!previous.has(key)) strips.push(strip);
        strip.stop = stop;
        current.set(key, strip);
      }
      x = Math.max(x, right + p.w);
    }
    previous = current;
  }

  const results = [];
  const min = minSide(s) + s.gap - eps;
  const rectangle = ({ x, y, right, stop }) => ({
    x,
    y,
    w: right - x,
    d: stop - y,
    h: s.height,
  });
  function options(area, l) {
    const rect = rectangle(area);
    if (Math.min(rect.w, rect.d) < min) return false;
    const side = Math.min(rect.w, rect.d);
    const square = { ...rect, w: side, d: side };
    const corner = l ?? {
      ...rect,
      cut: { right: true, front: true, w: rect.w / 2, d: rect.d / 2 },
    };
    const entry = { Rectangle: rect, Square: square };
    if (
      Math.min(corner.w - corner.cut.w, corner.d - corner.cut.d) >= min &&
      corner.w >= minimum(s, corner, "w") - eps &&
      corner.d >= minimum(s, corner, "d") - eps &&
      Math.min(corner.cut.w, corner.cut.d) >= 1
    )
      entry["L-shaped"] = corner;
    results.push(entry);
    return true;
  }

  const byStart = new Map();
  for (const strip of strips) {
    if (!byStart.has(strip.y)) byStart.set(strip.y, []);
    byStart.get(strip.y).push(strip);
  }
  const used = new Set();
  for (const a of strips) {
    if (used.has(a)) continue;
    const b = byStart
      .get(a.stop)
      ?.find((b) => !used.has(b) && (a.x === b.x || a.right === b.right));
    if (b) {
      const [wide, narrow] = a.right - a.x > b.right - b.x ? [a, b] : [b, a];
      const long = { ...narrow, y: a.y, stop: b.stop };
      const wideRect = rectangle(wide),
        longRect = rectangle(long);
      if (longRect.w >= min && wideRect.d >= min) {
        const outline = rectangle({ ...wide, y: a.y, stop: b.stop });
        const l = {
          ...outline,
          cut: {
            right: a.x === b.x,
            front: narrow === b,
            w: wideRect.w - longRect.w,
            d: narrow.stop - narrow.y,
          },
        };
        const area =
          wideRect.w * wideRect.d >= longRect.w * longRect.d ? wide : long;
        if (options(area, l)) {
          used.add(b);
          continue;
        }
      } else if (longRect.w >= min && options(long)) {
        used.add(b);
        continue;
      }
    }
    if (options(a) || a.right - a.x < min) continue;

    // Thin stepped strips can share a printable rectangle even when neither
    // side aligns. Keep the largest intersection along each starting strip.
    const pending = [{ ...a, path: [] }];
    let best;
    let bestArea = 0;
    for (const run of pending) {
      const area = (run.right - run.x) * (run.stop - run.y);
      if (run.stop - run.y >= min && area > bestArea) {
        best = run;
        bestArea = area;
      }
      for (const next of byStart.get(run.stop) ?? []) {
        if (used.has(next) || next.stop - next.y >= min) continue;
        const x = Math.max(run.x, next.x);
        const right = Math.min(run.right, next.right);
        if (right - x >= min)
          pending.push({
            x,
            right,
            y: run.y,
            stop: next.stop,
            path: [...run.path, next],
          });
      }
    }
    if (best && options(best)) {
      for (const strip of best.path) used.add(strip);
    }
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
