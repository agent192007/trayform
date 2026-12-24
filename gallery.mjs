import { offset } from "./layout.mjs";
import { outline } from "./model.mjs";

const colors = [
  "#a1ceca",
  "#e9b39f",
  "#efcd85",
  "#a4c8e3",
  "#c4b3d9",
  "#becf9d",
];
const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const nameLimit = 80;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, action, className) {
  const node = element("button", label, className);
  node.type = "button";
  node.onclick = action;
  return node;
}

function thumbnail(layout) {
  const canvas = element("canvas", undefined, "project-thumbnail");
  canvas.width = 528;
  canvas.height = 246;
  canvas.setAttribute("aria-hidden", "true");
  const context = canvas.getContext("2d");
  if (!context) return canvas;

  const scale = Math.min(
    (canvas.width - 52) / layout.w,
    (canvas.height - 52) / layout.d,
  );
  const width = layout.w * scale;
  const depth = layout.d * scale;
  context.translate((canvas.width - width) / 2, (canvas.height - depth) / 2);

  // Render the front lip and back edge before drawing the bin footprints.
  context.shadowColor = "#263e4136";
  context.shadowBlur = 15;
  context.shadowOffsetY = 8;
  context.fillStyle = "#8b6f5a";
  context.beginPath();
  context.roundRect(-7, -7, width + 14, depth + 20, 8);
  context.fill();
  context.shadowBlur = 0;
  context.shadowOffsetY = 0;
  context.fillStyle = "#d8bda4";
  context.beginPath();
  context.roundRect(-7, -7, width + 14, depth + 14, 7);
  context.fill();
  context.fillStyle = "#a9876d";
  context.fillRect(0, 0, width, depth);

  const margin = offset(layout);
  for (const bin of layout.bins) {
    const centerX = (margin + bin.x + bin.w / 2) * scale;
    const centerY = (margin + bin.y + bin.d / 2) * scale;
    context.beginPath();
    for (const [index, [x, y]] of outline(layout, bin).entries()) {
      const px = centerX + x * scale;
      const py = centerY - y * scale;
      if (index === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.fillStyle = colors[(bin.id - 1) % colors.length];
    context.fill();
    context.lineJoin = "round";
    context.lineWidth = 2;
    context.strokeStyle = "#283b3d56";
    context.stroke();
  }
  return canvas;
}

export function gallery(actions) {
  const byId = (id) => document.getElementById(id);
  const launch = byId("myProjects");
  const dialog = byId("projectLibrary");
  const list = byId("projectList");
  const error = byId("projectLibraryError");
  const form = byId("projectActionForm");
  const input = byId("projectActionName");
  const description = byId("projectActionDescription");
  const confirm = byId("projectActionConfirm");
  const close = byId("projectLibraryClose");
  const create = byId("newProject");
  const cancel = byId("projectActionCancel");
  let action;
  let busy = false;

  function showError(cause) {
    error.textContent = cause?.message || "";
    error.hidden = !error.textContent;
  }

  function setBusy(next) {
    busy = next;
    list.setAttribute("aria-busy", String(next));
    for (const control of dialog.querySelectorAll("button, input"))
      control.disabled = next;
  }

  function closeForm(restoreFocus = true) {
    const trigger = action?.trigger;
    action = undefined;
    showError();
    form.hidden = true;
    list.hidden = false;
    create.hidden = false;
    if (restoreFocus) (trigger || close).focus();
  }

  function openForm(type, record, trigger) {
    const deleting = type === "remove";
    const label = {
      create: "Create project",
      rename: "Save name",
      duplicate: "Duplicate project",
      remove: "Delete project",
    }[type];
    action = { type, record, trigger };
    showError();
    byId("projectActionTitle").textContent = {
      create: "New project",
      rename: "Rename project",
      duplicate: "Duplicate project",
      remove: "Delete project",
    }[type];
    description.textContent = deleting
      ? `Delete “${record.name}” from this browser? This can’t be undone.`
      : "";
    description.hidden = !deleting;
    confirm.textContent = label;
    confirm.classList.toggle("delete-confirm", deleting);
    byId("projectActionLabel").hidden = deleting;
    input.hidden = deleting;
    input.required = !deleting;
    input.setCustomValidity("");
    if (type === "duplicate")
      input.value = record.name.slice(0, nameLimit - 7) + " (copy)";
    else input.value = record?.name || "";
    list.hidden = true;
    create.hidden = true;
    form.hidden = false;
    if (deleting) cancel.focus();
    else {
      input.focus();
      input.select();
    }
  }

  async function run(operation) {
    if (busy) return;
    const focused = document.activeElement;
    showError();
    setBusy(true);
    try {
      await operation();
    } catch (cause) {
      showError(cause);
    } finally {
      setBusy(false);
      if (
        dialog.open &&
        dialog.contains(focused) &&
        !focused.closest("[hidden]")
      )
        focused.focus();
    }
  }

  function card(record, isActive) {
    const item = element("div", undefined, "project-card");
    const open = button(
      "",
      () =>
        run(async () => {
          await actions.open(record);
          dialog.close();
        }),
      "project-open",
    );
    open.setAttribute("aria-label", "Open " + record.name);

    const identity = element("span", undefined, "project-card-title");
    const title = element("span", record.name, "project-card-name");
    identity.append(title);
    if (isActive) {
      item.classList.add("project-active");
      identity.append(element("span", "Current", "project-badge"));
    }
    const count = record.layout.bins.length;
    const detail = element("span", undefined, "project-card-detail");
    const date = new Date(record.updatedAt);
    const updated = element("time", formatDate.format(date));
    updated.dateTime = date.toISOString();
    detail.append(`${count} ${count === 1 ? "bin" : "bins"} · `, updated);
    const body = element("span", undefined, "project-card-body");
    body.append(identity, detail);
    open.append(thumbnail(record.layout), body);
    open.title = "Open " + record.name;

    const menu = element("div", undefined, "project-card-actions");
    menu.append(
      button("Rename", (event) =>
        openForm("rename", record, event.currentTarget),
      ),
      button("Duplicate", (event) =>
        openForm("duplicate", record, event.currentTarget),
      ),
      button("Download JSON", () => run(() => actions.download(record))),
      button(
        "Delete",
        (event) => openForm("remove", record, event.currentTarget),
        "project-delete",
      ),
    );
    item.append(open, menu);
    return item;
  }

  async function refresh() {
    const { records, activeId } = await actions.list();
    list.replaceChildren(
      ...records.map((record) => card(record, record.id === activeId)),
    );
    if (!records.length)
      list.append(
        element("p", "No saved projects yet.", "project-list-message"),
      );
  }

  launch.onclick = () => {
    closeForm(false);
    list.replaceChildren(
      element("p", "Loading projects…", "project-list-message"),
    );
    dialog.showModal();
    void run(async () => {
      try {
        await refresh();
      } catch (cause) {
        list.replaceChildren();
        throw cause;
      }
    }).then(() => close.focus());
  };
  close.onclick = () => dialog.close();
  create.onclick = () => openForm("create", undefined, create);
  cancel.onclick = () => closeForm();
  dialog.addEventListener("cancel", (event) => {
    if (!action && !busy) return;
    event.preventDefault();
    if (action && !busy) closeForm();
  });
  input.oninput = () => input.setCustomValidity("");
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!action || busy) return;
    const { type, record } = action;
    const name = input.value.trim();
    if (type !== "remove" && !name) {
      input.setCustomValidity("Enter a project name.");
      input.reportValidity();
      return;
    }
    void run(async () => {
      if (type === "create") await actions.create(name);
      else if (type === "remove") await actions.remove(record);
      else await actions[type](record, name);
      if (type === "rename" || type === "remove") {
        closeForm(false);
        await refresh();
      } else dialog.close();
    }).then(() => {
      if (dialog.open && form.hidden) create.focus();
    });
  };

  return {
    status(record, text) {
      const name = byId("projectName");
      const status = byId("projectStatus");
      name.textContent = record?.name || "Current layout";
      name.title = name.textContent;
      if (status.textContent !== text) status.textContent = text;
    },
  };
}
