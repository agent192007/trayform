import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium } from "playwright";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument, decodePDFRawStream } from "pdf-lib";
import { decodeProject, encodeProject } from "./project.mjs";
import { defaults, grid, label, size } from "./layout.mjs";
import { stl } from "./model.mjs";

const app = new URL("./index.html", import.meta.url).href;
const referenceDrawer = { ...defaults, w: 609.6, d: 457.2, h: 76.2 };
const referenceProject = Buffer.from(
  encodeProject({ ...referenceDrawer, bins: grid(referenceDrawer), i: 0 }),
);
async function editor(browser, touch = false, init) {
  const context = await browser.newContext({
    offline: true,
    hasTouch: touch,
    viewport: touch
      ? { width: 412, height: 915 }
      : { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  if (init) await init(page);
  page.setDefaultTimeout(6000);
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(app);
  await page.waitForFunction(() => !document.body.inert);
  const byId = (id) => page.locator("#" + id);
  const click = async (...ids) => {
    for (const id of ids) await byId(id).click();
  };
  const field = (name) => page.getByRole("spinbutton", { name, exact: true });
  async function set(name, value) {
    await field(name).fill(String(value));
    await field(name).press("Enter");
  }
  async function select(id) {
    await byId("pick").selectOption({ label: id });
  }
  async function dims(id, expected) {
    await select(id);
    assert.equal(await byId("id").innerText(), id);
    assert.equal(
      await byId("measure").innerText(),
      expected.join(" × ") + " mm",
    );
  }
  async function download(id) {
    if (id === "saveProject") await click("moreActions");
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      click(id),
    ]);
    if (id === "saveProject") await byId("morePanel").waitFor({ state: "hidden" });
    return readFile(await file.path());
  }
  async function open(buffer) {
    await click("moreActions");
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      click("openProject"),
    ]);
    await byId("morePanel").waitFor({ state: "hidden" });
    await chooser.setFiles({
      name: "test.json",
      mimeType: "application/json",
      buffer,
    });
    await page.getByText("Project opened.", { exact: true }).waitFor();
  }
  const shape = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const reset = () => click("drawer", "reset", "bins");
  return {
    page,
    byId,
    click,
    field,
    set,
    select,
    dims,
    download,
    open,
    shape,
    reset,
  };
}
async function verifyKit(buffer, state) {
  const files = unzipSync(buffer);
  const names = state.bins.map((b) => label(b) + ".stl");
  assert.deepEqual(
    Object.keys(files).sort(),
    [...names, "Guide.pdf", "Guide.html"].sort(),
  );
  const html = strFromU8(files["Guide.html"]);
  assert.deepEqual(html.match(/B\d+\.stl/g), names);
  const doc = await PDFDocument.load(files["Guide.pdf"]);
  // The guide uses Helvetica with hex-encoded text operators.
  const text = doc
    .getPages()
    .flatMap((page) => {
      const streams = page.node.Contents();
      return Array.from({ length: streams.size() }, (_, i) => {
        const content = Buffer.from(
          decodePDFRawStream(streams.lookup(i)).decode(),
        ).toString("latin1");
        return Array.from(content.matchAll(/<([0-9A-F]+)> Tj/gi), (m) =>
          Buffer.from(m[1], "hex").toString("latin1"),
        ).join("\n");
      });
    })
    .join("\n");
  assert.deepEqual(text.match(/B\d+\.stl/g), names);
  for (const b of state.bins) {
    const dims =
      size(state, b)
        .map((n) => +n.toFixed(3))
        .join(" × ") + " mm";
    const row = label(b) + ".stl     " + dims;
    assert(html.includes(row) && text.includes(row));
    assert.deepEqual(files[label(b) + ".stl"], stl(state, b));
  }
  return { text, html };
}
test("offline Trayform", async (t) => {
  const browser = await chromium.launch({
    channel: process.env.TRAYFORM_BROWSER || "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  await t.test("phone More menu, About and persistent theme choices", async () => {
    const { page, byId, click } = await editor(browser, true, async (page) => {
      await page.setViewportSize({ width: 320, height: 740 });
      await page.emulateMedia({ colorScheme: "dark" });
    });
    try {
      const morePanel = byId("morePanel");
      const closeMenu = () => morePanel.waitFor({ state: "hidden" });
      const expectMoreFocus = () =>
        page.waitForFunction(() => document.activeElement.id === "moreActions");
      const chooseTheme = async (theme) => {
        await click("moreActions");
        await byId("theme").selectOption(theme);
        await closeMenu();
      };
      assert(await morePanel.isHidden());
      await byId("moreActions").tap();
      await page.locator("#morePanel:popover-open").waitFor();
      assert.deepEqual(
        await morePanel.locator("a[href], button, select").evaluateAll((controls) =>
          controls.map((control) => control.id).sort(),
        ),
        ["about", "openProject", "saveProject", "theme"],
      );
      await byId("about").focus();
      await page.keyboard.press("Escape");
      await closeMenu();
      await expectMoreFocus();
      const expectTheme = (theme) =>
        page.waitForFunction(
          (expected) => document.documentElement.dataset.theme === expected &&
            getComputedStyle(document.documentElement).colorScheme === expected,
          theme,
        );
      await expectTheme("dark");
      const background = (selector) =>
        page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
      const darkPage = await background("body");
      const darkScene = await background("article");
      await page.emulateMedia({ colorScheme: "light" });
      await expectTheme("light");
      assert.notEqual(await background("body"), darkPage);
      assert.notEqual(await background("article"), darkScene);
      await chooseTheme("dark");
      await expectTheme("dark");
      await page.reload();
      await page.waitForFunction(() => !document.body.inert);
      await expectTheme("dark");
      assert.equal(await byId("theme").inputValue(), "dark");
      const aboutDialog = byId("aboutDialog");
      await click("moreActions", "about");
      await closeMenu();
      await aboutDialog.waitFor({ state: "visible" });
      await click("aboutClose");
      await aboutDialog.waitFor({ state: "hidden" });
      await expectMoreFocus();
      await byId("moreActions").press("Enter");
      await byId("about").press("Enter");
      await closeMenu();
      await aboutDialog.waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await aboutDialog.waitFor({ state: "hidden" });
      await expectMoreFocus();
      await click("plan", "orbit", "myProjects");
      assert(await byId("projectLibrary").isVisible());
      assert.equal(await background("#projectLibrary"), darkPage);
      await page.locator('#projectList[aria-busy="false"]').waitFor();
      await page.keyboard.press("Escape");
      await byId("projectLibrary").waitFor({ state: "hidden" });
      await click("guide");
      assert(await byId("map").isVisible());
      await page.emulateMedia({ media: "print" });
      await page.waitForFunction(
        () => getComputedStyle(document.documentElement).colorScheme === "light",
      );
      await page.emulateMedia({ media: "screen" });
      await expectTheme("dark");
      await page.keyboard.press("Escape");
      await chooseTheme("light");
      await page.emulateMedia({ colorScheme: "dark" });
      await expectTheme("light");
      await chooseTheme("system");
      await expectTheme("dark");
      await page.reload();
      await expectTheme("dark");
      assert.equal(await byId("theme").inputValue(), "system");
    } finally {
      await page.context().close();
    }
  });
  await testLibrary(t, browser);
  const {
    page,
    byId,
    click,
    set,
    dims,
    download,
    open,
    reset,
    shape,
    field,
    select,
  } = await editor(browser);
  const resetReference = async () => {
    await reset();
    await open(referenceProject);
  };
  await t.test("new drawer defaults and restoring defaults", async () => {
    const drawerDimensions = async () => {
      await click("drawer");
      return Promise.all(
        ["Drawer width", "Drawer depth", "Drawer height"].map(async (name) =>
          Number(await field(name).inputValue()),
        ),
      );
    };
    const expectDefault = async () => {
      assert.deepEqual(await drawerDimensions(), [610, 460, 80]);
      await click("bins");
      assert.equal(await byId("pick").locator("option").count(), 6);
      for (let i = 1; i <= 6; i++)
        await dims("B0" + i, [202.13, 228.6, 50.8]);
    };
    await expectDefault();
    await open(referenceProject);
    assert.deepEqual(await drawerDimensions(), [609.6, 457.2, 76.2]);
    await reset();
    await expectDefault();
  });
  await t.test(
    "reference grid, small gaps, project transfer and nested print kit",
    async () => {
      await open(referenceProject);
      for (let i = 1; i <= 6; i++) await dims("B0" + i, [202, 227.2, 50.8]);
      await select("B01");
      await set("Bin width", 100);
      await click("add");
      assert.equal(
        await byId("proposed").innerText(),
        "101.2 × 227.2 × 50.8 mm",
      );
      await shape("Square");
      assert.equal(
        await byId("proposed").innerText(),
        "101.2 × 101.2 × 50.8 mm",
      );
      await shape("L-shaped");
      await click("confirm", "add", "confirm");
      await set("Bin height", 35);
      await dims("B08", [50.2, 113.2, 35]);
      const saved = await download("saveProject"),
        state = decodeProject(saved.toString());
      assert(state.bins[6].cut);
      const supportDialog = byId("supportDialog");
      assert(await supportDialog.isHidden());
      await verifyKit(await download("kit"), state);
      await supportDialog.waitFor({ state: "visible" });
      assert.equal(await supportDialog.getByRole("link").count(), 3);
      await click("continueDesigning");
      await supportDialog.waitFor({ state: "hidden" });
      const second = await editor(browser);
      await second.open(saved);
      assert.deepEqual(await second.download("saveProject"), saved);
      await second.click("undo");
      assert.equal(await second.byId("pick").locator("option").count(), 6);
      await second.click("redo");
      assert.deepEqual(await second.download("saveProject"), saved);
      await second.page.context().close();
    },
  );
  await t.test("support prompt returns after Escape until opted out", async () => {
    const { page, byId, click, download } = await editor(browser);
    try {
      const supportDialog = byId("supportDialog");
      await download("kit");
      await supportDialog.waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await supportDialog.waitFor({ state: "hidden" });
      assert.equal(await page.evaluate(() => localStorage.getItem("trayform.hideSupport")), null);
      await download("kit");
      await supportDialog.waitFor({ state: "visible" });
      await byId("hideSupport").check();
      await click("continueDesigning");
      await supportDialog.waitFor({ state: "hidden" });
      assert(await page.evaluate(() => localStorage.getItem("trayform.hideSupport")));
      await download("kit");
      assert(await supportDialog.isHidden());
      await page.reload();
      await page.waitForFunction(() => !document.body.inert);
      await download("kit");
      assert(await supportDialog.isHidden());
    } finally {
      await page.context().close();
    }
  });
  await t.test(
    "staggered dividers, clear, delete, undo and import",
    async () => {
      await resetReference();
      await click("shared");
      await set("Bin width", 150);
      await dims("B02", [254, 227.2, 50.8]);
      for (let id of ["B04", "B05"]) await dims(id, [202, 227.2, 50.8]);
      await select("B01");
      await set("Bin depth", 120);
      await dims("B01", [150, 120, 50.8]);
      await dims("B02", [254, 120, 50.8]);
      for (let id of ["B04", "B05"]) await dims(id, [202, 334.4, 50.8]);
      for (let id of ["B03", "B06"]) await dims(id, [202, 227.2, 50.8]);
      await resetReference();
      await click("layout");
      await set("Columns", 1);
      await set("Rows", 1);
      await click("bins", "remove");
      assert(await byId("kit").isDisabled());
      await click("undo");
      await dims("B01", [607.6, 455.2, 50.8]);
      await reset();
      await select("B04");
      await set("Bin height", 39);
      const saved = await download("saveProject");
      await click("layout", "removeAll");
      assert(await byId("guide").isDisabled());
      await click("undo");
      assert.deepEqual(await download("saveProject"), saved);
      await click("redo");
      assert(await byId("kit").isDisabled());
      await open(saved);
      assert.deepEqual(await download("saveProject"), saved);
      await click("undo");
      assert(await byId("kit").isDisabled());
    },
  );
  await t.test(
    "reference narrow gaps, disconnected openings and touching L bins",
    async () => {
      await resetReference();
      for (const [width, canAdd, canMakeL] of [
        [179.3, false, false],
        [179.2, true, false],
        [157.2, true, false],
        [156.4, true, true],
      ]) {
        await set("Bin width", width);
        await click("add");
        assert.equal(await byId("confirm").isVisible(), canAdd);
        if (canAdd)
          assert.equal(
            await page.getByRole("button", { name: "L-shaped" }).isEnabled(),
            canMakeL,
          );
        await click("cancel");
      }
      await set("Bin width", 100);
      await select("B03");
      await set("Bin width", 120);
      await click("add");
      assert.equal(await byId("gap").locator("option").count(), 2);
      await shape("Choose gap 2");
      assert.equal(
        await byId("proposed").innerText(),
        "81.2 × 227.2 × 50.8 mm",
      );
      await click("cancel");
      await resetReference();
      for (const id of ["B01", "B02"]) {
        await select(id);
        await set("Bin width", 100);
        await set("Bin depth", 100);
        await click("add");
        assert.equal(
          await byId("proposed").innerText(),
          "202 × 227.2 × 50.8 mm",
        );
        await click("confirm");
      }
      await select("B07");
      await click("shared");
      await set("Bin width", 160);
      await dims("B08", [244, 227.2, 50.8]);
      await dims("B02", [142, 100, 50.8]);
      await dims("B01", [100, 100, 50.8]);
      await click("add");
      assert(await byId("options").isHidden());
      await click("cancel");
    },
  );
  await t.test("stepped opening across three shallow strips", async () => {
    await reset();
    await click("layout");
    await set("Columns", 2);
    await click("drawer");
    await set("Drawer width", 121.2);
    await set("Drawer depth", 101.2);
    await click("bins", "shared");
    for (const id of ["B01", "B04"]) {
      await select(id);
      await set("Bin width", 29.2);
    }
    await click("alone");
    for (const [i, depth] of [44.2, 24.2, 44.2, 64.2].entries()) {
      await select("B0" + (i + 1));
      await set("Bin depth", depth);
    }
    await click("add");
    assert.equal(await byId("proposed").innerText(), "59.2 × 29.2 × 50.8 mm");
    await shape("Square");
    assert.equal(await byId("proposed").innerText(), "29.2 × 29.2 × 50.8 mm");
    await click("cancel");
  });
  await t.test(
    "bed fits in one orientation, both orientations or neither",
    async () => {
      const exportKit = async () => {
        const kit = await download("kit");
        await click("continueDesigning");
        return verifyKit(kit, decodeProject((await download("saveProject")).toString()));
      };
      await reset();
      await click("drawer");
      await set("Print bed depth", 210);
      assert.match(await byId("rotateWarning").innerText(), /90°/);
      const rotated = await exportKit();
      for (const output of Object.values(rotated))
        assert.match(output, /Rotate 90°/);
      await set("Print bed width", 200);
      assert.match(await byId("warning").innerText(), /B01/);
      const tooBig = await exportKit();
      for (const output of Object.values(tooBig))
        assert.match(output, /Check bed size/);
      await page.reload();
      await click("drawer");
      assert.equal(await field("Print bed width").inputValue(), "200");
      await click("inch");
      await set("Print bed width", 10);
      await click("mm");
      assert.equal(await field("Print bed width").inputValue(), "254");
      await set("Print bed depth", 256);
      assert.equal(await byId("warning").innerText(), "");
      assert.equal(await byId("rotateWarning").innerText(), "");
    },
  );
  await t.test(
    "both views, slider, drag, one-step undo, rotation, zoom and Alt",
    async () => {
      await resetReference();
      const handle = page.getByRole("button", { name: "Drag B01 right edge" });
      const width = async () => Number(await field("Bin width").inputValue());
      async function drag(target, dx, dy, alt = false) {
        const { x, y } = await center(target);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y + dy, { steps: 5 });
        if (alt) await page.keyboard.down("Alt");
        await page.mouse.up();
        if (alt) await page.keyboard.up("Alt");
      }
      for (let view of ["orbit", "plan"]) {
        await click(view);
        await set("Bin width", 140);
        assert.equal(await width(), 140);
        await page.getByRole("slider", { name: "Bin width slider" }).click();
        assert((await width()) < 140);
        await click("undo");
        assert.equal(await width(), 140);
        await drag(handle, -30, 0);
        assert((await width()) < 140);
        await click("undo");
        assert.equal(await width(), 140);
        await set("Bin width", 202);
      }
      await drag(handle, -2, 0);
      assert.equal(await width(), 202);
      await drag(handle, -2, 0, true);
      assert((await width()) < 202);
      await click("undo");
      assert.equal(await width(), 202);
      await click("orbit");
      const box = await byId("scene").boundingBox();
      await page.mouse.move(box.x + 40, box.y + 65);
      await page.mouse.down();
      const before = await center(handle);
      await page.mouse.move(box.x + 125, box.y + 85, { steps: 4 });
      await page.mouse.up();
      assert.notDeepEqual(await center(handle), before);
      await drag(handle, -32, 0);
      assert((await width()) < 202);
      await click("undo");
      await click(
        "plan",
        "plus",
        "plus",
        "plus",
        "plus",
        "plus",
        "plus",
        "plus",
        "plus",
      );
      // At 4x the selected edge starts outside the viewport. Pan it into the center.
      const edge = await center(handle),
        middle = await center(byId("scene"));
      await page.mouse.move(box.x + 30, box.y + 30);
      await page.mouse.down({ button: "right" });
      await page.mouse.move(
        box.x + 30 + middle.x - edge.x,
        box.y + 30 + middle.y - edge.y,
        { steps: 5 },
      );
      await page.mouse.up({ button: "right" });
      assert(Math.abs((await center(handle)).y - middle.y) < 2);
      await drag(handle, -30, 0);
      assert((await width()) < 202);
      await click("undo");
      assert.equal(await width(), 202);
    },
  );
  await t.test(
    "move by name in plan and rotated 3D, cancel, snap and undo",
    async () => {
      const { page, click, set, download, byId } = await editor(browser);
      const state = async () =>
        decodeProject((await download("saveProject")).toString());
      const name = (id) =>
        page.getByRole("button", { name: "Select " + id, exact: true });
      const bin = name("B01");
      async function move(dx, dy, key) {
        const p = await center(bin);
        await page.mouse.move(p.x, p.y);
        await page.mouse.down();
        await page.mouse.move(p.x + dx, p.y + dy, { steps: 4 });
        if (key) await page.keyboard.down(key);
        await page.mouse.up();
        if (key) await page.keyboard.up(key);
      }
      await click("plan");
      const full = await state();
      await move(65, 30);
      assert.deepEqual(await state(), full);
      assert(await byId("undo").isDisabled());
      await set("Bin width", 100);
      await set("Bin depth", 100);
      await click("shared");
      await name("B02").click();
      const before = await state();
      assert.equal(before.i, 1);
      await move(32, 40, "Escape");
      assert.deepEqual(await state(), before);
      await move(32, 40);
      const after = await state();
      const { x, y } = after.bins[0];
      assert(x > 0 && y > 0);
      const expected = structuredClone(before);
      expected.i = 0;
      Object.assign(expected.bins[0], { x, y });
      assert.deepEqual(after, expected);
      await click("undo");
      assert.deepEqual(await state(), before);
      await click("redo");
      assert.deepEqual(await state(), after);
      await page.reload();
      assert.deepEqual(await state(), after);
      await click("plan");
      const scale =
        ((await center(name("B03"))).x - (await center(name("B02"))).x) /
        (after.bins[2].x - after.bins[1].x);
      const nearWall = Math.round((2 - x) * scale);
      await move(nearWall, 0);
      assert.equal((await state()).bins[0].x, 0);
      await click("undo");
      await move(nearWall, 0, "Alt");
      assert((await state()).bins[0].x > 0);
      await click("undo", "snap");
      await move(nearWall, 0);
      assert((await state()).bins[0].x > 0);
      await click("undo", "snap", "orbit");
      const box = await byId("scene").boundingBox();
      await page.mouse.move(box.x + 35, box.y + 45);
      await page.mouse.down();
      await page.mouse.move(box.x + 110, box.y + 85, { steps: 3 });
      await page.mouse.up();
      await click("plus");
      const p = await center(bin);
      await move(14, 9);
      const q = await center(bin);
      assert(Math.abs(q.x - p.x - 14) < 2 && Math.abs(q.y - p.y - 9) < 2);
      assert.notDeepEqual((await state()).bins[0], after.bins[0]);
      await click("undo");
      assert.deepEqual(await state(), after);
      await click("drawer", "reset", "bins", "plan");
      const source = await center(bin);
      const destination = await center(name("B05"));
      await name("B05").click();
      await click("remove");
      // Aim just short of an exact fit on both axes.
      const vacancy = await state();
      await page.mouse.move(source.x, source.y);
      await page.mouse.down();
      await page.mouse.move(destination.x - 2, destination.y - 2);
      assert.deepEqual(await center(bin), destination);
      // Keep dragging diagonally into an occupied cell, then release there.
      await page.mouse.move(destination.x + 55, destination.y - 35, {
        steps: 4,
      });
      assert.deepEqual(await center(bin), destination);
      await page.mouse.up();
      const placed = await state();
      assert.deepEqual(
        placed.bins.slice(1),
        full.bins.filter((b) => b.id !== 1 && b.id !== 5),
      );
      assert(Math.abs(placed.bins[0].x - full.bins[4].x) < 1e-6);
      assert(Math.abs(placed.bins[0].y - full.bins[4].y) < 1e-6);
      await click("undo");
      assert.deepEqual(await state(), vacancy);
      await page.context().close();
    },
  );
  await t.test(
    "touchscreen resize of a 22 mm bin and name drags in both views",
    async () => {
      const mobile = await editor(browser, true);
      await mobile.click("plan");
      await mobile.set("Bin width", 22);
      await mobile.set("Bin depth", 22);
      const handle = mobile.page.getByRole("button", {
        name: "Drag B01 right edge",
      });
      await handle.scrollIntoViewIfNeeded();
      const p = await center(handle);
      const session = await mobile.page.context().newCDPSession(mobile.page);
      const touch = (type, touchPoints) =>
        session.send("Input.dispatchTouchEvent", { type, touchPoints });
      await touch("touchStart", [p]);
      await touch("touchMove", [{ ...p, x: p.x + 25 }]);
      await touch("touchEnd", []);
      await mobile.page.waitForFunction(
        () =>
          Number(document.querySelector('[aria-label="Bin width"]').value) > 22,
      );
      await mobile.click("undo");
      await mobile.dims("B01", [22, 22, 50.8]);
      await mobile.set("Bin width", 100);
      await mobile.set("Bin depth", 100);
      const name = mobile.page.getByRole("button", {
        name: "Select B01",
        exact: true,
      });
      for (const view of ["plan", "orbit"]) {
        await mobile.click(view);
        const start = await center(name);
        await touch("touchStart", [start]);
        await touch("touchMove", [{ x: start.x + 12, y: start.y + 21 }]);
        await touch("touchEnd", []);
        const moved = decodeProject(
          (await mobile.download("saveProject")).toString(),
        );
        assert(moved.bins[0].x > 0 && moved.bins[0].y > 0);
        await mobile.click("undo");
      }
    },
  );
});
async function center(locator) {
  const box = await locator.boundingBox();
  assert(box, "Expected a visible control");
  return {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
  };
}

async function testLibrary(t, browser) {
  const legacy = { ...referenceDrawer, bins: grid(referenceDrawer), i: 2 };
  legacy.bins[2].h = 39;
  legacy.bins[2].custom = true;
  const seed = (text) => (page) =>
    page.addInitScript((value) => {
      if (!sessionStorage.seeded) {
        localStorage.setItem("trayform", value);
        sessionStorage.seeded = "yes";
      }
    }, text);
  const saved = (page, name) =>
    page.waitForFunction(
      (name) =>
        document.querySelector("#projectStatus").textContent.trim() ===
          "Saved" &&
        (!name ||
          document.querySelector("#projectName").textContent.trim() === name),
      name,
    );
  await t.test(
    "migrate once, manage named projects and keep separate histories",
    async () => {
      const { page, click, byId, set, download } = await editor(
        browser,
        false,
        seed(JSON.stringify(legacy)),
      );
      const state = async () =>
        decodeProject((await download("saveProject")).toString());
      const card = (name) =>
        page.locator(".project-card").filter({
          has: page.getByRole("button", {
            name: "Open " + name,
            exact: true,
          }),
        });
      const action = (name, text) =>
        card(name).getByRole("button", { name: text }).click();
      const nameProject = async (name) => {
        await byId("projectActionName").fill(name);
        await click("projectActionConfirm");
      };
      const recovered = "Recovered project",
        kitchen = "Kitchen <drawer>",
        tools = "Tools",
        copy = "Spare";
      await saved(page, recovered);
      assert.deepEqual(await state(), legacy);
      await click("myProjects");
      await card(recovered).locator("canvas").waitFor();
      await click("newProject");
      await nameProject(kitchen);
      await saved(page, kitchen);
      assert(await byId("undo").isDisabled());
      await set("Bin width", 100);
      await click("add");
      await page.getByRole("button", { name: "L-shaped", exact: true }).click();
      await click("confirm");
      const layout = await state();
      assert(layout.bins.at(-1).cut);
      const [kit] = await Promise.all([
        page.waitForEvent("download"),
        click("kit"),
      ]);
      assert.equal(kit.suggestedFilename(), "Kitchen _drawer_.zip");
      await click("continueDesigning");
      await click("myProjects");
      await action(kitchen, "Rename");
      await nameProject(tools);
      await card(tools).waitFor();
      await saved(page, tools);
      const [json] = await Promise.all([
        page.waitForEvent("download"),
        action(tools, "Download JSON"),
      ]);
      assert.deepEqual(
        decodeProject(await readFile(await json.path(), "utf8")),
        layout,
      );
      await action(tools, "Duplicate");
      await nameProject(copy);
      await saved(page, copy);
      assert.deepEqual(await state(), layout);
      await click("remove");
      await saved(page, copy);
      await page.reload();
      await saved(page, copy);
      assert.equal((await state()).bins.length, 6);
      await click("myProjects");
      await action(tools, "Open " + tools);
      await saved(page, tools);
      assert.deepEqual(await state(), layout);
      assert(await byId("undo").isDisabled());
      await click("myProjects");
      await action(tools, "Delete");
      await click("projectActionCancel");
      await card(tools).waitFor();
      for (const name of [recovered, copy, tools]) {
        await action(name, "Delete");
        await click("projectActionConfirm");
        await card(name).waitFor({ state: "detached" });
      }
      await click("projectLibraryClose");
      await page.reload();
      await saved(page, "Untitled project");
      assert.equal(
        await page.evaluate(() => localStorage.getItem("trayform")),
        JSON.stringify(legacy),
      );
      await click("myProjects");
      await card("Untitled project").waitFor();
      assert.equal(await page.locator(".project-card").count(), 1);
      await page.context().close();
    },
  );
  await t.test(
    "conflicting tabs preserve both the stored layout and the unsaved JSON",
    async () => {
      const { page, set, download, byId } = await editor(browser);
      const other = await page.context().newPage();
      await other.goto(app);
      await saved(other);
      await set("Bin width", 111);
      await saved(page);
      const input = other.getByRole("spinbutton", {
        name: "Bin width",
        exact: true,
      });
      await input.fill("125");
      await input.press("Enter");
      await other.locator("#storageWarning").waitFor({ timeout: 4000 });
      assert(await other.locator("#myProjects").isDisabled());
      await other.locator("#moreActions").click();
      assert(await other.locator("#saveProject").isEnabled());
      const [file] = await Promise.all([
        other.waitForEvent("download"),
        other.locator("#saveProject").click(),
      ]);
      assert.equal(
        decodeProject(await readFile(await file.path(), "utf8")).bins[0].w,
        125.8,
      );
      await page.reload();
      await saved(page);
      assert.equal(
        decodeProject((await download("saveProject")).toString()).bins[0].w,
        111.8,
      );
      assert(await byId("storageWarning").isHidden());
      await page.context().close();
    },
  );
  await t.test(
    "unavailable storage and unreadable legacy data preserve JSON downloads",
    async () => {
      const unavailable = (page) =>
        page.addInitScript(() => {
          Object.defineProperty(window, "indexedDB", { value: undefined });
        });
      for (const [init, expected] of [
        [seed("bad data"), "bad data"],
        [unavailable, null],
      ]) {
        const { page, byId, set, download } = await editor(
          browser,
          false,
          init,
        );
        await byId("storageWarning").waitFor();
        assert(await byId("myProjects").isDisabled());
        await set("Bin width", 123);
        assert.equal(
          decodeProject((await download("saveProject")).toString()).bins[0].w,
          123.8,
        );
        assert.equal(
          await page.evaluate(() => localStorage.getItem("trayform")),
          expected,
        );
        await page.context().close();
      }
    },
  );
  await t.test("phone project creation and reopening", async () => {
    const { page, click, byId } = await editor(browser, true);
    await page.setViewportSize({ width: 375, height: 740 });
    for (const name of ["Kitchen", "Office", "Phone"]) {
      await click("myProjects", "newProject");
      await byId("projectActionName").fill(name);
      await click("projectActionConfirm");
      await saved(page, name);
    }
    await click("myProjects");
    await page
      .getByRole("button", { name: "Open Untitled project", exact: true })
      .waitFor();
    assert(
      await byId("projectLibrary").evaluate(
        (dialog) => dialog.scrollWidth <= dialog.clientWidth + 1,
      ),
    );
    const cards = page.locator(".project-card");
    assert(
      await cards.evaluateAll((items) =>
        items.every((card) => card.scrollHeight <= card.clientHeight + 1),
      ),
    );
    await cards.last().getByRole("button", { name: "Rename" }).tap();
    await byId("projectActionName").fill("  ");
    await click("projectActionConfirm");
    assert(await byId("projectActionForm").isVisible());
    await page.keyboard.press("Escape");
    await byId("projectActionForm").waitFor({ state: "hidden" });
    await page
      .getByRole("button", { name: "Open Untitled project", exact: true })
      .tap();
    await saved(page, "Untitled project");
    await page.context().close();
  });
  await t.test(
    "a failed write keeps the last saved version and permits a backup",
    async () => {
      const { page, set, byId, download } = await editor(browser);
      await set("Bin width", 115);
      await saved(page);
      await page.evaluate(() => {
        IDBObjectStore.prototype.put = () => {
          throw new DOMException("Full", "QuotaExceededError");
        };
      });
      await set("Bin width", 110);
      await byId("storageWarning").waitFor();
      assert.match(await byId("storageWarning").innerText(), /full/);
      assert.equal(
        decodeProject((await download("saveProject")).toString()).bins[0].w,
        110.8,
      );
      await page.reload();
      await saved(page);
      assert.equal(
        decodeProject((await download("saveProject")).toString()).bins[0].w,
        115.8,
      );
      await page.context().close();
    },
  );
}
