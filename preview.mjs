import * as T from "three";
import { geometry } from "./model.mjs";
import { label, offset, edge, center, span } from "./layout.mjs";
export function preview(host, labels, select, drag, choose, move, nudge) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.prepend(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 20000),
    group = new T.Group();
  camera.up.set(0, 0, 1);
  const light = new T.DirectionalLight(0xfff9f4, 2.25);
  light.position.set(-3, -5, 8);
  scene.add(group, light, new T.HemisphereLight(0xffffff, 0xe1eaff, 1.95));
  let angle = 0.48,
    tilt = 0.86,
    panX = 0,
    panY = 0,
    zoom = 1,
    top = false,
    s,
    index,
    scale,
    down,
    meshes = [],
    ui,
    ghosts = [];
  function draw() {
    if (!s) return;
    let w = host.clientWidth,
      h = host.clientHeight;
    renderer.setSize(w, h);
    let a = top ? 0 : angle,
      t = top ? Math.PI / 2 : tilt;
    camera.position
      .set(Math.sin(a) * Math.cos(t), -Math.cos(a) * Math.cos(t), Math.sin(t))
      .multiplyScalar(8000);
    camera.lookAt(0, 0, 0);
    let x = Math.abs(Math.cos(a)),
      y = Math.abs(Math.sin(a));
    scale =
      down?.axis && ui.drawer
        ? down.scale
        : zoom *
          Math.min(
            (w - 65) / (x * s.w + y * s.d + 24),
            (h - 40) /
              ((x * s.d + y * s.w + 24) * Math.sin(t) + s.h * Math.cos(t)),
          );
    Object.assign(camera, {
      left: -w / 2 / scale,
      right: w / 2 / scale,
      top: h / 2 / scale,
      bottom: -h / 2 / scale,
    });
    camera.left -= panX / scale;
    camera.right -= panX / scale;
    camera.top += panY / scale;
    camera.bottom += panY / scale;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const focusedLabel = labels.contains(document.activeElement)
      ? document.activeElement.ariaLabel
      : null;
    let nextFocus;
    labels.replaceChildren();
    const controlSize = matchMedia("(any-pointer: coarse)").matches ? 34 : 24;
    const occupied = [];
    function marker(b, x, y, text, title, axis, end, action, classes) {
      let v = new T.Vector3(
        b.x + x + offset(s) - s.w / 2,
        s.d / 2 - offset(s) - b.y - y,
        b.h - s.h / 2,
      ).project(camera);
      let el = document.createElement("button");
      let px = ((v.x + 1) * w) / 2;
      let py = ((1 - v.y) * h) / 2;
      el.textContent = text;
      el.title = title;
      el.ariaLabel = title;
      el.onpointerdown = (e) => e.stopPropagation();
      if (axis) {
        let dir =
          axis === "x"
            ? [Math.cos(a), Math.sin(a) * Math.sin(t)]
            : axis === "y"
              ? [-Math.sin(a), Math.cos(a) * Math.sin(t)]
              : [0, -Math.max(0.6, Math.cos(t))];
        if (text === "↔") {
          let arrow = document.createElement("span");
          arrow.textContent = text;
          arrow.style.transform =
            "rotate(" + Math.atan2(dir[1], dir[0]) + "rad)";
          el.replaceChildren(arrow);
        }
        el.onkeydown = (e) => {
          let sign = {
            ArrowLeft: -1,
            ArrowRight: 1,
            ArrowUp: axis === "h" ? 1 : -1,
            ArrowDown: axis === "h" ? -1 : 1,
          }[e.key];
          if (!sign) return;
          e.preventDefault();
          drag(axis, end, sign * (e.shiftKey ? 10 : 1), false, true);
          drag(axis, end, 0, true);
          Array.from(labels.children)
            .find((b) => b.title === title)
            ?.focus();
        };
        el.className = "handle" + (axis === "h" ? " height" : "");
        el.style.cursor =
          Math.abs(dir[0]) > Math.abs(dir[1]) ? "ew-resize" : "ns-resize";
        el.onpointerdown = (e) => {
          e.stopPropagation();
          if (down || !e.isPrimary || e.button !== 0) return;
          e.preventDefault();
          el.focus({ preventScroll: true });
          host.setPointerCapture(e.pointerId);
          down = {
            pointerId: e.pointerId,
            axis,
            end,
            dir,
            scale,
            x: e.clientX,
            y: e.clientY,
            alt: e.altKey,
          };
        };
        if (px >= 0 && px <= w && py >= 0 && py <= h) {
          let direction = Math.atan2(dir[1], dir[0]);
          if (end === 0) direction += Math.PI;
          const width = axis === "h" ? Math.max(30, controlSize) : controlSize;
          [px, py] = controlPosition(px, py, direction, width);
        }
      } else {
        el.className = "tag " + classes;
        el.onclick = action;
      }
      el.style.left = px + "px";
      el.style.top = py + "px";
      labels.append(el);
      if (title === focusedLabel) nextFocus = el;
      if (classes === "selected")
        occupied.push([px, py, el.offsetWidth, el.offsetHeight]);
      return el;
    }
    // Keep controls individually reachable when their projected edges cluster.
    function controlPosition(x, y, direction, width) {
      const inside = (cx, cy) => [
        Math.max(width / 2, Math.min(w - width / 2, cx)),
        Math.max(controlSize / 2, Math.min(h - controlSize / 2, cy)),
      ];
      const clear = (cx, cy) =>
        occupied.every(
          ([ox, oy, ow, oh]) =>
            Math.abs(cx - ox) >= (width + ow) / 2 + 2 ||
            Math.abs(cy - oy) >= (controlSize + oh) / 2 + 2,
        );
      for (let radius of [0, 12, 24, 36, 48, 60]) {
        for (let step of [0, 1, -1, 2, -2, 3, -3, 4]) {
          const a = direction + (step * Math.PI) / 4;
          const [cx, cy] = inside(
            x + Math.cos(a) * radius,
            y + Math.sin(a) * radius,
          );
          if (clear(cx, cy)) {
            occupied.push([cx, cy, width, controlSize]);
            return [cx, cy];
          }
        }
      }
      return inside(x, y);
    }
    for (let [i, b] of s.bins.entries()) {
      if (i === index || Math.min(b.w, b.d) * scale > 48) {
        const tag = marker(
          b,
          ...center(b),
          label(b),
          "Select " + label(b),
          null,
          null,
          () => select(i),
          i === index && !ui.proposals ? "selected" : "",
        );
        if (!ui.proposals) enableMove(tag, i, a, t);
      }
    }
    if (ui.proposals) {
      ui.proposals.forEach((b, i) =>
        marker(
          b,
          ...center(b),
          "+" + (i + 1),
          "Choose gap " + (i + 1),
          null,
          null,
          () => choose(i),
          "gap " + (i === ui.chosen ? "selected" : ""),
        ),
      );
      nextFocus?.focus({ preventScroll: true });
      return;
    }
    if (ui.drawer) {
      let b = { x: 0, y: 0, w: span(s, "w"), d: span(s, "d"), h: s.h };
      marker(b, b.w, b.d / 2, "W", "Drag drawer width", "x", 1);
      marker(b, b.w * 0.67, b.d, "D", "Drag drawer depth", "y", 1);
      marker(b, 0, b.d, "↕ H", "Drag drawer height", "h", 1);
    } else if (s.bins[index]) {
      let b = s.bins[index];
      for (let axis of ["x", "y"])
        for (let end of [0, 1]) {
          let e = edge(b, axis, end),
            middle = e.start + e.length / 2;
          if (
            ui.shared &&
            (e.line < 1e-5 ||
              e.line >= span(s, axis === "x" ? "w" : "d") - 1e-5)
          )
            continue;
          let horizontal = axis === "x";
          let side = horizontal
            ? end
              ? "right"
              : "left"
            : end
              ? "front"
              : "back";

          let symbol = "↔";
          marker(
            b,
            horizontal ? end * b.w : middle - b.x,
            horizontal ? middle - b.y : end * b.d,
            symbol,
            "Drag " + label(b) + " " + side + " edge",
            axis,
            end,
          );
        }
      let [cx, cy] = center(b);
      marker(
        b,
        cx - 0.18 * b.w,
        cy - Math.max(32 / scale, 0.2 * b.d),
        "↕ H",
        "Drag " + label(b) + " height",
        "h",
        1,
      );
    }
    nextFocus?.focus({ preventScroll: true });
  }
  function update(state, i, options) {
    ui = options;
    s = state;
    index = i;
    for (let m of group.children) {
      m.geometry.dispose();
      m.material.dispose();
    }
    group.clear();
    function box(w, d, h, x, y, z, color) {
      let m = new T.Mesh(
        new T.BoxGeometry(w, d, h),
        new T.MeshStandardMaterial({ color }),
      );
      m.position.set(x, y, z - s.h / 2);
      group.add(m);
    }
    let { w, d, h } = s;
    box(w + 16, d + 16, 6, 0, 0, -3, 0x76685c);
    for (let k of [-1, 1]) {
      box(w + 16, 8, h, 0, k * (d / 2 + 4), h / 2, 0xe0c2a0);
      box(8, d, h, k * (w / 2 + 4), 0, h / 2, 0xd8b690);
    }
    let handle = w * 0.21;
    box(handle, 7, 7, 0, -d / 2 - 19, h * 0.48, 0x37434a);
    for (let k of [-1, 1])
      box(6, 10, 6, k * (handle / 2 - 3), -d / 2 - 13, h * 0.48, 0x37434a);
    function makeBin(b, j, ghost = false) {
      let m = new T.Mesh(
        geometry(s, b),
        new T.MeshStandardMaterial({
          color: ghost
            ? 0x26d7b4
            : i === j && !ui.proposals
              ? 0xff9560
              : [0x89b7b6, 0xe9b7a5, 0xf1cf82, 0x92bbdb, 0xb5a6d5, 0xb1cb9e][
                  (b.id - 1) % 6
                ],
          transparent: ghost,
          opacity: ghost ? (j === ui.chosen ? 0.85 : 0.38) : 1,
          vertexColors: true,
          flatShading: true,
        }),
      );
      m.position.set(
        offset(s) + b.x + b.w / 2 - w / 2,
        d / 2 - offset(s) - b.y - b.d / 2,
        -h / 2,
      );
      group.add(m);
      return m;
    }
    meshes = s.bins.map((b, j) => makeBin(b, j));
    ghosts = (ui.proposals || []).map((b, j) => makeBin(b, j, true));
    draw();
  }
  host.oncontextmenu = (e) => e.preventDefault();
  function enableMove(tag, bin, angle, tilt) {
    tag.classList.add("movable");
    tag.title = "Drag or use arrow keys to move " + tag.textContent + " · Click or press Enter to select";
    tag.setAttribute("aria-description", "Use the arrow keys to move 1 mm. Hold Shift for 10 mm steps.");
    tag.setAttribute(
      "aria-keyshortcuts",
      "ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown",
    );
    tag.onkeydown = (e) => {
      const x = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
      const y = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
      if ((!x && !y) || e.altKey || e.ctrlKey || e.metaKey || down) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      nudge(bin, x * step, y * step);
    };
    tag.onclick = (e) => {
      if (e.detail === 0) select(bin);
    };
    tag.onpointerdown = (e) => {
      e.stopPropagation();
      if (down || !e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      tag.focus({ preventScroll: true });
      host.setPointerCapture(e.pointerId);
      down = {
        bin,
        pointerId: e.pointerId,
        threshold: e.pointerType === "touch" ? 8 : 4,
        x: e.clientX,
        y: e.clientY,
        alt: e.altKey,
        scale,
        cosAngle: Math.cos(angle),
        sinAngle: Math.sin(angle),
        sinTilt: Math.sin(tilt),
      };
    };
  }
  host.onpointerdown = (e) => {
    if (down || !e.isPrimary || (e.button !== 0 && e.button !== 2)) return;
    host.setPointerCapture(e.pointerId);
    down = {
      pointerId: e.pointerId,
      pan: e.button === 2 || (top && e.pointerType === "touch"),
      select: e.button === 0,
      threshold: e.pointerType === "touch" ? 8 : 4,
      panX,
      panY,
      x: e.clientX,
      y: e.clientY,
      angle,
      tilt,
    };
  };
  function resizeAt(e, x, y) {
    if (
      x === (down.lastX ?? 0) &&
      y === (down.lastY ?? 0) &&
      e.altKey === down.alt
    )
      return;
    down.lastX = x;
    down.lastY = y;
    down.alt = e.altKey;
    drag(
      down.axis,
      down.end,
      ((down.dir[0] * x + down.dir[1] * y) /
        (down.scale * (down.dir[0] ** 2 + down.dir[1] ** 2))) *
        (ui.drawer && down.axis !== "h" ? 2 : 1),
      false,
      e.altKey,
    );
  }
  function moveAt(e, x, y) {
    if (!down.moved) {
      if (Math.hypot(x, y) < down.threshold) return;
      down.moved = true;
      host.classList.add("moving-bin");
    }
    if (x === down.lastX && y === down.lastY && e.altKey === down.alt) return;
    down.lastX = x;
    down.lastY = y;
    down.alt = e.altKey;
    // Undo the vertical foreshortening and the camera's in-plane rotation.
    const projectedY = y / down.sinTilt;
    down.dx = (down.cosAngle * x + down.sinAngle * projectedY) / down.scale;
    down.dy = (down.cosAngle * projectedY - down.sinAngle * x) / down.scale;
    move(down.bin, down.dx, down.dy, false, down.alt);
  }
  function endMove(done) {
    const { bin, pointerId, moved, dx = 0, dy = 0, alt } = down;
    down = null;
    host.classList.remove("moving-bin");
    if (done === "cancel" && host.hasPointerCapture(pointerId))
      host.releasePointerCapture(pointerId);
    if (moved || done === "cancel") move(bin, dx, dy, done, alt);
    else select(bin);
  }
  host.onpointermove = (e) => {
    if (down?.pointerId !== e.pointerId) return;
    const x = e.clientX - down.x;
    const y = e.clientY - down.y;
    if (down.bin !== undefined) return moveAt(e, x, y);
    if (down.axis) return resizeAt(e, x, y);
    if (!down.moved && Math.hypot(x, y) < down.threshold) return;
    down.moved = true;
    if (down.pan) {
      panX = down.panX + x;
      panY = down.panY + y;
      draw();
    } else if (!top) {
      angle = down.angle - x * 0.008;
      tilt = Math.max(0.18, Math.min(1.55, down.tilt + y * 0.008));
      draw();
    }
  };
  host.onpointerup = (e) => {
    if (down?.pointerId !== e.pointerId) return;
    let { axis, end, x, y, moved, select: canSelect, threshold } = down;
    if (down.bin !== undefined) {
      moveAt(e, e.clientX - x, e.clientY - y);
      return endMove(true);
    }
    if (axis) resizeAt(e, e.clientX - x, e.clientY - y);
    down = null;
    if (axis) return drag(axis, end, 0, true);
    if (
      canSelect &&
      !moved &&
      Math.hypot(e.clientX - x, e.clientY - y) < threshold
    ) {
      let r = host.getBoundingClientRect(),
        ray = new T.Raycaster();
      ray.setFromCamera(
        {
          x: ((x - r.left) / r.width) * 2 - 1,
          y: 1 - ((y - r.top) / r.height) * 2,
        },
        camera,
      );
      let ghost = ray.intersectObjects(ghosts)[0];
      if (ghost) return choose(ghosts.indexOf(ghost.object));
      let hit = ray.intersectObjects(meshes)[0];
      if (hit) select(meshes.indexOf(hit.object));
    }
  };
  host.onpointercancel = host.onlostpointercapture = (e) => {
    if (down?.pointerId !== e.pointerId) return;
    if (down.bin !== undefined) return endMove("cancel");
    const { axis, end } = down;
    down = null;
    if (axis) drag(axis, end, 0, "cancel");
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && down?.bin !== undefined) {
      e.preventDefault();
      endMove("cancel");
    }
  });
  function magnify(f) {
    if (down?.bin !== undefined) return;
    zoom = Math.min(4, Math.max(0.4, zoom * f));
    draw();
  }
  host.onwheel = (e) => {
    e.preventDefault();
    magnify(e.deltaY > 0 ? 0.9 : 1.1);
  };
  new ResizeObserver(draw).observe(host);
  return {
    update,
    magnify,
    reset(plan = top) {
      if (down?.bin !== undefined) endMove("cancel");
      top = plan;
      panX = panY = 0;
      zoom = 1;
      angle = 0.48;
      tilt = 0.86;
      draw();
    },
  };
}
