import { zipSync, strToU8 } from "fflate";
import { bedFit } from "./bed.mjs";
import { guide, pdf } from "./guide.mjs";
import { label, size } from "./layout.mjs";
import { stl } from "./model.mjs";

const bedSize = (bed) => `${bed.w} × ${bed.d} mm`;
const listNames = (bins) => {
  const names = bins.slice(0, 4).map(label).join(", ");
  return bins.length > 4 ? `${names} and ${bins.length - 4} more` : names;
};

function checkBed(state, bins, bed) {
  const oversized = [],
    rotating = [];
  for (const bin of bins) {
    const fit = bedFit(state, bin, bed);
    if (fit === "oversize") oversized.push(bin);
    if (fit === "rotate") rotating.push(bin);
  }
  return { oversized, rotating };
}

function bedMessages({ oversized, rotating }, bed) {
  return {
    warning: oversized.length
      ? `${listNames(oversized)} exceed${oversized.length === 1 ? "s" : ""} the ${bedSize(bed)} print bed.`
      : "",
    rotation: rotating.length
      ? `${listNames(rotating)} fit${rotating.length === 1 ? "s" : ""} the print bed after a 90° rotation.`
      : "",
  };
}

export function setupExports({
  getState,
  getBed,
  getName,
  openPrintBed,
  message,
  filename,
  download,
}) {
  const $ = (id) => document.getElementById(id);
  const kitButton = $("kit");
  const kitLabel = $("kitLabel");
  const idleKitLabel = kitLabel.textContent;
  const singleButton = $("single");
  const exportCheck = $("exportCheck");
  const placement = $("placement");
  const supportDialog = $("supportDialog");
  const hideSupport = $("hideSupport");
  const supportKey = "trayform.hideSupport";
  let pending,
    displayedGuide,
    lastKit,
    exporting = false;

  function setText(id, text) {
    const element = $(id);
    if (element.textContent !== text) element.textContent = text;
  }

  function render() {
    const state = getState();
    const bed = getBed();
    const all = checkBed(state, state.bins, bed);
    const selected = state.bins[state.i];
    const single = selected ? checkBed(state, [selected], bed) : null;
    const { warning, rotation } = bedMessages(all, bed);
    setText("warning", warning);
    setText("rotateWarning", rotation);
    $("bedSettingsShortcut").hidden = !warning && !rotation;

    const kitStatus = all.oversized.length
      ? `${all.oversized.length} oversized`
      : all.rotating.length
        ? `${all.rotating.length} to rotate`
        : "";
    setText("kitBedStatus", kitStatus);
    $("kitBedStatus").hidden = !kitStatus;
    const kitDetails = [
      "Downloads a ZIP with all bins and both placement guides.",
      warning,
      rotation,
    ]
      .filter(Boolean)
      .join(" ");
    setText("kitBedDetails", kitDetails);
    kitButton.title = kitDetails;

    const singleStatus = single?.oversized.length
      ? "Oversized"
      : single?.rotating.length
        ? "Rotate 90°"
        : "";
    setText("singleBedStatus", singleStatus);
    $("singleBedStatus").hidden = !singleStatus;
    const selectedMessages = single ? bedMessages(single, bed) : null;
    const singleDetails = selected
      ? [
          `Downloads ${label(selected)}.stl.`,
          selectedMessages.warning,
          selectedMessages.rotation,
        ]
          .filter(Boolean)
          .join(" ")
      : "";
    setText("singleBedDetails", singleDetails);
    singleButton.title = singleDetails;
  }

  function showExportSupport(fileName, snapshot) {
    lastKit = snapshot;
    try {
      hideSupport.checked = localStorage.getItem(supportKey) === "1";
    } catch {
      // Use the checkbox state for this session if browser storage is blocked.
    }
    if (hideSupport.checked) return;
    setText("supportFilename", fileName);
    if (!supportDialog.open) supportDialog.showModal();
  }

  supportDialog
    .querySelector(".support-footer")
    .before(document.querySelector("#aboutDialog .support").cloneNode(true));
  hideSupport.onchange = () => {
    try {
      if (hideSupport.checked) localStorage.setItem(supportKey, "1");
      else localStorage.removeItem(supportKey);
    } catch {
      hideSupport.parentElement.lastChild.textContent = " Hide until reload";
    }
  };

  async function exportFiles(snapshot) {
    const { state, bed, target, fileName } = snapshot;
    if (exporting) return;
    try {
      if (target === "single") {
        download(fileName, stl(state, state.bins[state.i]));
        return;
      }
      exporting = true;
      kitButton.setAttribute("aria-busy", "true");
      kitLabel.textContent = "Preparing ZIP…";
      const files = {
        "Guide.pdf": await pdf(state, bed),
        "Guide.html": strToU8(
          '<!doctype html><meta charset="utf-8"><title>Placement guide</title>' +
            guide(state, bed),
        ),
      };
      for (const bin of state.bins)
        files[label(bin) + ".stl"] = stl(state, bin);
      download(fileName, zipSync(files));
      showExportSupport(fileName, snapshot);
    } catch {
      message(
        `Could not export ${target === "single" ? "the bin STL" : "the kit ZIP"}. Try again.`,
      );
    } finally {
      exporting = false;
      kitButton.removeAttribute("aria-busy");
      kitLabel.textContent = idleKitLabel;
    }
  }

  function requestExport(target) {
    if (exporting || exportCheck.open) return;
    const state = structuredClone(getState());
    const bed = { ...getBed() };
    const bins =
      target === "single" ? state.bins.slice(state.i, state.i + 1) : state.bins;
    if (!bins.length) return;
    const fileName =
      target === "single"
        ? label(bins[0]) + ".stl"
        : filename(getName(), ".zip");
    const snapshot = { state, bed, target, fileName };
    const { oversized, rotating } = checkBed(state, bins, bed);
    if (!oversized.length) return exportFiles(snapshot);

    pending = snapshot;
    setText(
      "exportCheckDetails",
      `${oversized.length === 1 ? "This bin is" : `${oversized.length} bins are`} too large for the ${bedSize(bed)} print bed in either orientation. Resize the marked bins or use a larger bed.`,
    );
    $("exportOversized").replaceChildren(
      ...oversized.map((bin) => {
        const item = document.createElement("li");
        const footprint = size(state, bin)
          .slice(0, 2)
          .map((n) => +n.toFixed(3))
          .join(" × ");
        item.textContent = `${label(bin)} · ${footprint} mm`;
        return item;
      }),
    );
    setText(
      "exportCheckRotate",
      bedMessages({ oversized: [], rotating }, bed).rotation,
    );
    $("exportCheckRotate").hidden = !rotating.length;
    exportCheck.showModal();
  }

  function openGuide(snapshot) {
    if (placement.open) return;
    displayedGuide = snapshot ?? {
      state: structuredClone(getState()),
      bed: { ...getBed() },
    };
    $("map").innerHTML = guide(displayedGuide.state, displayedGuide.bed);
    placement.showModal();
  }

  kitButton.onclick = () => requestExport("kit");
  singleButton.onclick = () => requestExport("single");
  $("exportAnyway").onclick = () => {
    const snapshot = pending;
    pending = null;
    exportCheck.close();
    if (snapshot) void exportFiles(snapshot);
  };
  exportCheck.onclose = () => {
    if (!exportCheck.open) pending = null;
  };
  $("exportBack").onclick = () => exportCheck.close();
  $("exportBedSettings").onclick = () => {
    exportCheck.close();
    openPrintBed();
  };
  $("bedSettingsShortcut").onclick = openPrintBed;

  $("guide").onclick = () => openGuide();
  $("openExportGuide").onclick = () => {
    supportDialog.close();
    openGuide(lastKit);
  };
  const pdfButton = $("pdf");
  pdfButton.onclick = async () => {
    const { state, bed } = displayedGuide;
    pdfButton.disabled = true;
    try {
      download("Guide.pdf", await pdf(state, bed), "application/pdf");
    } catch {
      message("Could not download the placement guide. Try again.");
    } finally {
      pdfButton.disabled = false;
    }
  };
  $("close").onclick = () => placement.close();
  $("print").onclick = () => window.print();

  return { render };
}
