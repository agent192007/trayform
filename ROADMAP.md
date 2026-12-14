# Trayform roadmap

This is a proposed order of work. Start with [the setup guide](INFO.md). Update the checkboxes and record the test results as each item ships.

## Working baseline

**December 14, 2026.** The offline editor supports editable project files and clearing a drawer in one step. All 12 automated tests passed and the offline bundle rebuilt successfully. The [README](README.md) describes the current controls. The reference editor was checked while signed out. Its downloadable files required sign-in, and physical prints have not been tested.

**Next milestone** is [resizing and gap detection](#2-check-more-resizing-and-gap-cases).

## 1. Move editable projects between PCs

**Completed December 13, 2026.** See [project transfer instructions](INFO.md#move-an-editable-drawer-design).

- [x] Add **Save project** and **Open project** in `template.html` and `app.mjs`. Keep printable STL and ZIP export separate.
- [x] Define a versioned JSON format for drawer settings, bin IDs, footprints, cutouts, custom heights and selection. Reuse the existing local storage migration for older layouts.
- [x] Validate types, finite numbers, ranges, unique IDs, cutouts and selection before calling `valid()`. Reject unsupported versions and corrupt files without changing the open layout.
- [x] Test a round trip in a second browser profile with an L-shaped bin, another bin in its cutout and a custom height. Confirm IDs, print dimensions and the map match. Undo should restore the previous layout.

Verified in two isolated Chrome profiles using the offline bundle. B07 was L-shaped and B08 occupied its cutout at 50.2 × 113.2 × 35 mm. The selected bin, project data and guide matched after reopening. Undo restored the prior layout and redo restored the import. Invalid JSON and an unsupported version left the layout and history unchanged. The exported ZIP contained B01–B08 and both guides. The kit test checked each STL against its listed dimensions.

### Clear a drawer

- [x] Add **Layout → Remove all bins** below Reset grid. Preserve drawer settings and restore all bins and the selection with one Undo.

Verified in Chrome on December 14. Clearing disabled the button and print controls. Undo restored B04 with its custom height, and Redo cleared the drawer again. Add bin, reloading an empty layout and Reset grid all worked.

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
| Set a 1 × 1 grid, delete the last bin, then Undo | Empty drawer disables print exports. Undo restores B01 |
| Set B04 height to 39 mm, then choose Layout → Remove all bins | Drawer settings stay unchanged. Undo restores six bins with B04 selected at 39 mm. Redo clears the drawer again |
| Save a project, clear the drawer, then open the saved JSON | All six bins return. One Undo restores the empty drawer |
