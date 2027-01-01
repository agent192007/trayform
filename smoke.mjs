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
const referenceFit = { margin: 1, gap: 0.8 };
const referenceDrawer = { ...defaults, ...referenceFit, w: 609.6, d: 457.2, h: 76.2 };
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
  const initialSection = await page.locator("nav [aria-pressed=true]").getAttribute("id");
  if (initialSection !== "bins") await click("bins");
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
  const reset = () => click("drawer", "reset", "resetConfirm", "bins");
  return {
    page,
    initialSection,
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
    initialSection,
  } = await editor(browser);
  const resetReference = async () => {
    await reset();
    await open(referenceProject);
  };
  await t.test("new drawer defaults and restoring defaults", async () => {
    assert.equal(initialSection, "drawer");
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
        await dims("B0" + i, [203.07, 229.7, 50.8]);
    };
    await expectDefault();
    await open(referenceProject);
    assert.deepEqual(await drawerDimensions(), [609.6, 457.2, 76.2]);
    await reset();
    await expectDefault();
    await select("B01");
    await set("Bin width", 100);
    const custom = await download("saveProject");
    await click("layout", "even", "resetCancel");
    assert.deepEqual(await download("saveProject"), custom);
    await click("even", "resetConfirm");
    await page.waitForFunction(() => document.querySelector("#measure").textContent.startsWith("203.07 ×"));
    await click("undo");
    assert.deepEqual(await download("saveProject"), custom);
  });
  await t.test("numeric input errors preserve committed geometry and allow correction", async () => {
    const { page, byId, click, field, set, download } = await editor(browser);
    try {
      const width = field("Bin width");
      const original = await download("saveProject");
      for (const value of ["0", "9999", ""]) {
        await set("Bin width", value);
        assert.equal(await width.inputValue(), value);
        assert.equal(await width.getAttribute("aria-invalid"), "true");
        assert(await width.locator("xpath=ancestor::label").locator(".field-error").isVisible());
        assert.deepEqual(await download("saveProject"), original);
      }
      await set("Bin width", 100);
      assert.notEqual(await width.getAttribute("aria-invalid"), "true");
      assert.match(await byId("measure").innerText(), /^100 ×/);

      await click("drawer");
      await set("Print bed width", 0);
      const bed = field("Print bed width");
      assert.equal(await bed.inputValue(), "0");
      assert.equal(await bed.getAttribute("aria-invalid"), "true");
      await set("Print bed width", 210);
      assert.notEqual(await bed.getAttribute("aria-invalid"), "true");
    } finally {
      await page.context().close();
    }
  });
  await t.test("All bins measurements align in both themes", async () => {
    const { page } = await editor(browser);
    try {
      for (const theme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: theme });
        await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme);
        const [height, radius, slider] = await Promise.all([
          page.getByRole("spinbutton", { name: "Default height" }).boundingBox(),
          page.getByRole("spinbutton", { name: "Corner radius" }).boundingBox(),
          page.getByRole("slider", { name: "Corner radius slider" }).boundingBox(),
        ]);
        assert.equal(height.y, radius.y);
        assert.equal(height.height, radius.height);
        assert(slider.y >= radius.y + radius.height);
      }
    } finally {
      await page.context().close();
    }
  });
  await t.test("a WebGL failure leaves the project tools accessible", async () => {
    const { page, byId, click, download } = await editor(browser, false, (page) =>
      page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (name, ...options) {
          return name.startsWith("webgl") ? null : getContext.call(this, name, ...options);
        };
      }),
    );
    try {
      assert(await byId("previewUnavailable").isVisible());
      assert(await byId("views").isHidden());
      await click("myProjects");
      await page.locator(".project-card").first().waitFor();
      await click("projectLibraryClose", "guide");
      assert(await byId("map").isVisible());
      await click("close");
      assert.equal(decodeProject((await download("saveProject")).toString()).bins.length, 6);
    } finally {
      await page.context().close();
    }
  });
  await t.test("bin selection and keyboard moves retain focus and respect neighboring bins", async () => {
    const { page, byId, click, set, download } = await editor(browser);
    const name = (bin) => page.getByRole("button", { name: "Select " + bin, exact: true });
    const state = async () => decodeProject((await download("saveProject")).toString());
    const expectFocus = (control) => control.evaluate((el) => el === document.activeElement);
    try {
      await click("plan");
      const initial = await state();
      await name("B01").press("ArrowRight");
      assert(await expectFocus(name("B01")));
      assert.deepEqual(await state(), initial);
      await name("B02").press("Enter");
      assert.equal(await byId("id").innerText(), "B02");
      assert(await expectFocus(name("B02")));
      await name("B01").press("Enter");
      await set("Bin width", 100);
      await set("Bin depth", 100);
      const before = await state();
      for (const view of ["plan", "orbit"]) {
        await click(view);
        await name("B01").press("Shift+ArrowRight");
        assert(await expectFocus(name("B01")));
        const moved = await state();
        assert.equal(moved.bins[0].x, before.bins[0].x + 10);
        assert.deepEqual(moved.bins.slice(1), before.bins.slice(1));
        await click("undo");
        assert.deepEqual(await state(), before);
      }
      await click("add");
      assert(await expectFocus(byId("gap")));
      await page.keyboard.press("Escape");
      assert(await byId("create").isHidden());
      assert(await expectFocus(byId("add")));
    } finally {
      await page.context().close();
    }
  });
  await t.test("fit presets update measurements, survive reload and export correctly", async () => {
    const fit = await editor(browser);
    const { page, byId, click, field, set, dims, download, open } = fit;
    const radio = (name) => page.getByRole("radio", { name, exact: true });
    const summary = byId("fitAllowances").locator("summary");
    const state = async () => decodeProject((await download("saveProject")).toString());
    try {
      await click("drawer", "binClearanceShortcut");
      assert(await summary.evaluate((el) => el === document.activeElement));
      assert(await radio("Standard").isChecked());
      assert.equal(await byId("fitMargin").innerText(), "0.2 mm");
      assert(await field("Gap between bins").isHidden());

      await radio("Standard").focus();
      await page.keyboard.press("ArrowLeft");
      assert(await radio("Snug").isChecked());
      assert.equal(await byId("fitGap").innerText(), "0.1 mm");
      await dims("B01", [203.2, 229.85, 50.8]);
      const snug = await state();
      assert.deepEqual([snug.margin, snug.gap, snug.wall, snug.base], [0.1, 0.1, 2, 2]);
      await verifyKit(await download("kit"), snug);
      await click("continueDesigning", "undo");
      assert(await radio("Standard").isChecked());
      await click("redo");
      assert(await radio("Snug").isChecked());

      await radio("Snug").focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      assert(await radio("Loose").isChecked());
      assert.equal(await byId("fitMargin").innerText(), "0.4 mm");
      await dims("B01", [202.8, 229.4, 50.8]);
      await click("drawer", "inch", "bins");
      assert.equal(await byId("fitGap").innerText(), "0.0157 in");
      await click("drawer", "mm", "bins");

      await radio("Loose").focus();
      await page.keyboard.press("ArrowRight");
      assert(await radio("Custom").isChecked());
      assert.equal(await field("Gap between bins").inputValue(), "0.4");
      await page.waitForFunction(() => document.querySelector("#projectStatus").textContent === "Saved");
      await page.reload();
      await page.waitForFunction(() => !document.body.inert);
      await summary.click();
      assert(await radio("Custom").isChecked());
      for (const [name, value] of [
        ["Gap at drawer walls", 0.3],
        ["Gap between bins", 0.1],
        ["Wall thickness", 2.6],
        ["Floor thickness", 2.4],
      ]) await set(name, value);
      const custom = await state();
      assert.deepEqual([custom.margin, custom.gap, custom.wall, custom.base], [0.3, 0.1, 2.6, 2.4]);
      await open(referenceProject);
      assert(await radio("Custom").isChecked());
      await dims("B01", [202, 227.2, 50.8]);
      assert.equal(await field("Gap at drawer walls").inputValue(), "1");
      await set("Gap at drawer walls", 0.2);
      await set("Gap between bins", 0.2);
      assert(await radio("Custom").isChecked());
      assert(await field("Wall thickness").isVisible());
      await open(Buffer.from(encodeProject(custom)));
      assert.deepEqual(await state(), custom);
    } finally {
      await page.context().close();
    }
  });
  await t.test("fit choices work by touch and reject a change that leaves a bin too narrow", async () => {
    const { page, byId, set, dims, download } = await editor(browser, true, async (page) => {
      await page.setViewportSize({ width: 320, height: 740 });
      await page.emulateMedia({ colorScheme: "dark" });
    });
    try {
      await byId("fitAllowances").locator("summary").tap();
      const snug = page.getByRole("radio", { name: "Snug", exact: true });
      await snug.tap();
      assert(await snug.isChecked());
      assert(await byId("fitPresets").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await set("Bin width", 22);
      const before = await download("saveProject");
      await page.getByRole("radio", { name: "Loose", exact: true }).tap();
      assert(await snug.isChecked());
      assert.match(await byId("fitError").innerText(), /B01/);
      await dims("B01", [22, 229.85, 50.8]);
      assert.deepEqual(await download("saveProject"), before);
    } finally {
      await page.context().close();
    }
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
      assert(await byId("resetDialog").isVisible());
      await click("resetCancel");
      assert(await byId("removeAll").evaluate((el) => el === document.activeElement));
      assert.deepEqual(await download("saveProject"), saved);
      await click("removeAll", "resetConfirm");
      await byId("undo").and(page.locator(":focus")).waitFor();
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
        if (canAdd) await click("cancel");
        else assert(await byId("addHelp").isVisible());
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
      assert(await byId("addHelp").isVisible());
    },
  );
  await t.test("stepped opening across three shallow strips", async () => {
    const settings = { ...defaults, ...referenceFit };
    await open(Buffer.from(encodeProject({ ...settings, bins: grid(settings), i: 0 })));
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
      assert.match(await byId("kitBedStatus").innerText(), /exceed|oversize|too large/i);
      assert.match(await byId("singleBedStatus").innerText(), /exceed|oversize|too large/i);
      const files = [];
      const trackFile = (file) => files.push(file.suggestedFilename());
      page.on("download", trackFile);
      await click("single");
      assert(await byId("exportCheck").isVisible());
      await click("exportBack");
      assert.deepEqual(files, []);
      await click("single", "exportBedSettings");
      assert(await byId("exportCheck").isHidden());
      assert(await byId("bedWidth").evaluate((el) => el === document.activeElement));
      await click("single");
      const single = await download("exportAnyway");
      const state = decodeProject((await download("saveProject")).toString());
      assert.deepEqual(single, Buffer.from(stl(state, state.bins[state.i])));
      assert.equal(files[0], "B01.stl");

      await click("kit");
      assert(await byId("exportCheck").isVisible());
      const tooBig = await verifyKit(await download("exportAnyway"), state);
      for (const output of Object.values(tooBig))
        assert.match(output, /exceed|oversize|too large/i);
      assert.equal(await byId("supportFilename").innerText(), "Untitled project.zip");
      await click("openExportGuide");
      assert(await byId("placement").isVisible());
      await click("close");
      page.off("download", trackFile);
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
      await click("drawer", "reset", "resetConfirm", "bins", "plan");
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
      assert.equal(await byId("drawer").getAttribute("aria-pressed"), "true");
      await click("bins");
      await set("Bin width", 100);
      const [backup] = await Promise.all([
        page.waitForEvent("download"),
        click("moreActions", "saveProject"),
      ]);
      assert.equal(backup.suggestedFilename(), "Kitchen _drawer_.json");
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
        125 + defaults.gap,
      );
      await page.reload();
      await saved(page);
      assert.equal(
        decodeProject((await download("saveProject")).toString()).bins[0].w,
        111 + defaults.gap,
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
          123 + defaults.gap,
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
        110 + defaults.gap,
      );
      await page.reload();
      await saved(page);
      assert.equal(
        decodeProject((await download("saveProject")).toString()).bins[0].w,
        115 + defaults.gap,
      );
      await page.context().close();
    },
  );
}
