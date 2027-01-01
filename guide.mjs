import { PDFDocument, rgb } from "pdf-lib";
import { center, label, size, offset } from "./layout.mjs";
import { outline } from "./model.mjs";
import { bedFit, defaultBed } from "./bed.mjs";
function plan(s, labelScale = 1) {
  return s.bins.map((b) => {
    let [cx, cy] = center(b);
    let points = outline(s, b).map(([x, y]) => [
      offset(s) + b.x + b.w / 2 + x,
      offset(s) + b.y + b.d / 2 - y,
    ]);
    return {
      points,
      x: offset(s) + b.x + cx,
      y: offset(s) + b.y + cy,
      name: label(b),
      font: Math.min(
        (s.w / 32) * labelScale,
        (s.d / 22) * labelScale,
        (b.w - (b.cut?.w || 0)) / 3,
        (b.d - (b.cut?.d || 0)) / 2,
      ),
    };
  });
}
const title = (s) => "Trayform   /   " + [s.w, s.d, s.h].join(" × ") + " mm";
const bedNote = {
  fits: "",
  rotate: "    Rotate 90°",
  oversize: "    Exceeds print bed",
};
const row = (s, b, bed) =>
  label(b) +
  ".stl     " +
  size(s, b)
    .map((v) => +v.toFixed(3))
    .join(" × ") +
  " mm" +
  (b.cut ? "    L-shaped" : "") +
  bedNote[bedFit(s, b, bed)];
const instructions = (bed) =>
  `Bed ${bed.w} × ${bed.d} mm. Print base down. Match IDs from back to front.`;
const oversizeAdvice = (s, bed) =>
  s.bins.some((b) => bedFit(s, b, bed) === "oversize")
    ? "For marked bins, use a larger print bed or resize the bin before slicing."
    : "";
export function guide(s, bed = defaultBed) {
  const advice = oversizeAdvice(s, bed);
  return (
    '<section style="font:14px system-ui;max-width:650px;margin:auto"><h2>' +
    title(s) +
    "</h2><p>" +
    instructions(bed) + (advice ? " " + advice : "") +
    '</p><svg role="img" aria-label="Bin placement, drawer front at bottom" style="width:100%;max-height:40vh" viewBox="0 0 ' +
    s.w +
    " " +
    s.d +
    '">' +
    plan(s, 1.5)
      .map(
        (b) =>
          '<polygon points="' +
          b.points.join(" ") +
          '" fill="#d1eae6" stroke="#2f5555" stroke-width=".5"/><text x="' +
          b.x +
          '" y="' +
          b.y +
          '" text-anchor="middle" dominant-baseline="middle" font-weight="600" font-size="' +
          b.font +
          '">' +
          b.name +
          "</text>",
      )
      .join("") +
    '</svg><div style="text-align:center;margin:8px 0 22px">Drawer front</div><b>Outside width × depth × height</b>' +
    s.bins.map((b) => "<p>" + row(s, b, bed) + "</p>").join("") +
    "</section>"
  );
}
export async function pdf(s, bed = defaultBed) {
  let doc = await PDFDocument.create(),
    page = doc.addPage(),
    font = await doc.embedFont("Helvetica");
  let ink = rgb(0.12, 0.22, 0.24);
  function text(str, y, size = 12, x = 40) {
    page.drawText(str, { font, size, x, y, color: ink });
  }
  text(title(s), 782, 19);
  text(instructions(bed), 750);
  const advice = oversizeAdvice(s, bed);
  if (advice) text(advice, 731, 10);
  let scale = Math.min(510 / s.w, 380 / s.d),
    left = (595 - s.w * scale) / 2;
  for (let b of plan(s)) {
    let path =
      "M" +
      b.points.map(([x, y]) => x * scale + " " + y * scale).join(" L") +
      " Z";
    page.drawSvgPath(path, {
      x: left,
      y: 722,
      color: rgb(0.83, 0.92, 0.91),
      borderColor: ink,
      borderWidth: 0.6,
    });
    let f = b.font * scale;
    text(
      b.name,
      722 - b.y * scale - f / 3,
      f,
      left + b.x * scale - font.widthOfTextAtSize(b.name, f) / 2,
    );
  }
  let y = 722 - s.d * scale - 20;
  text("Drawer front", y, 11, 265);
  function heading() {
    y -= 36;
    text("Print file     /     Outside width × depth × height", y, 14);
    y -= 25;
  }
  heading();
  for (let b of s.bins) {
    if (y < 40) {
      page = doc.addPage();
      y = 830;
      heading();
    }
    text(row(s, b, bed), y);
    y -= 19;
  }
  return doc.save();
}
