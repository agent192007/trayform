# Trayform roadmap

This is a proposed order of work. Start with [the setup guide](INFO.md). Update the checkboxes and record the test results as each item ships.

## Working baseline

Commit [e9907c6](https://github.com/agent192007/trayform/commit/e9907c6fd47392279423c8e4c8f22c959ba47a32) contains the offline editor. A fresh Windows clone passed all eight tests and rebuilt successfully. The [README](README.md) describes the current controls. The reference editor was checked while signed out. Its downloadable files required sign-in, and physical prints have not been tested.

## 1. Move editable projects between PCs

**Recommended first task.** Replace the [manual transfer](INFO.md#move-an-editable-drawer-design) with local file controls. This directly addresses the risk of losing work when switching computers or browser profiles.

- [ ] Add **Save project** and **Open project** in `template.html` and `app.mjs`. Keep printable STL and ZIP export separate.
- [ ] Define a versioned JSON format for drawer settings, bin IDs, footprints, cutouts, custom heights and selection. Reuse the existing local storage migration for older layouts.
- [ ] Validate types, finite numbers, ranges, unique IDs, cutouts and selection before calling `valid()`. Reject unsupported versions and corrupt files without changing the open layout.
- [ ] Test a round trip in a second browser profile with an L-shaped bin, another bin in its cutout and a custom height. Confirm IDs, print dimensions and the map match. Undo should restore the previous layout.

## 2. Check more resizing and gap cases

The original issue was how bins move and how new bins occupy free space. Trayform uses its own gap search and snapping rules. Prioritize reproducible differences.

- [ ] Compare narrow strips, stepped gaps, multiple disconnected openings and touching L-shaped bins with the [reference editor](https://stlbuddy.com/drawer-organizer). Record starting dimensions, actions and expected choices for each mismatch.
- [ ] Add a failing case to `test.mjs` before adjusting `gaps()`, `divider()` or `limits()` in `layout.mjs`. Ensure every proposed bin fits and Undo reverses a drag in one step.
- [ ] Check numeric entry, sliders and handle drags in both views. Include high zoom, rotated cameras, small bins, touch input and Alt to bypass snapping.

## 3. Verify real prints

- [ ] Open a rectangular STL and an L-shaped STL in a slicer. Check the reported dimensions, bottom layer, walls, inside corners and any mesh repair warnings.
- [ ] Print a small pair of neighboring bins. Record printer, material, nozzle, expected and measured dimensions, and whether the pair fits. Keep clearance defaults unchanged until measurements support a change.
- [ ] Replace the fixed 256 × 256 mm warning with configurable bed dimensions. Test a bin that fits only after a 90-degree rotation and one that exceeds both orientations.

## 4. Automate release checks

- [ ] Run `npm ci`, `npm test` and `npm run build` in a clean checkout. Compare the tracked bundle using `git diff --exit-code -- index.html`. Check line endings if Windows reports a modified file with an empty diff.
- [ ] Add a browser smoke test for the cases below. Verify the downloaded ZIP has one STL per bin, a readable PDF and an HTML guide with matching IDs.

## Quick regression checks

Use a separate browser profile to preserve your own design. Start each row from **Drawer → Restore defaults** in millimeters.

| Action | Expected result |
| --- | --- |
| Inspect the initial 3 × 2 grid | Six bins, each 202 × 227.2 × 50.8 mm |
| Set B01 width to 100 in Bin only, then choose Add bin | Rectangle measures 101.2 × 227.2 mm. Square measures 101.2 × 101.2 mm |
| Repeat the width change, add an L-shaped bin, then choose Add bin again | Remaining opening measures 50.2 × 113.2 mm |
| Use Shared divider and set B01 width to 150 | B02 grows to 254 mm. B04 and B05 remain 202 mm wide |
| Repeat the shared width change and set B01 depth to 120 | B01 and B02 are 120 mm deep. B04 and B05 are 334.4 mm deep. B03 and B06 remain 227.2 mm deep |
| Set a 1 × 1 grid, delete the last bin, then Undo | Empty drawer disables exports. Undo restores B01 |
