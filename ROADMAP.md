# Trayform roadmap

This is a proposed order of work. Start with [the setup guide](INFO.md). Update the checkboxes and record the test results as each item ships.

## Working baseline

The rounded default drawer build passed 26 unit tests and 16 offline Chrome scenarios, including touch and keyboard access to More, repeat exports and support prompt opt-out. See the [README](README.md) for controls. Reference checks used the signed-out editor. Its downloads required sign-in.

**Physical printing passed**, as confirmed by the user. The [print record](#3-verify-real-prints) still needs the printer settings and measured dimensions.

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

**Completed December 15, 2026.** Reference comparisons used millimeters, 1 mm wall clearance and 0.8 mm between bins. Start from a 609.6 × 457.2 mm drawer with a 3 × 2 grid unless specified.

- [x] Compare narrow, stepped, disconnected and touching L cases with the [reference editor](https://stlbuddy.com/drawer-organizer).
- [x] Reproduce failures before fixing narrow L proposals, stepped space, fractional boundaries and shared L corners. Validate proposed placements and one-step Undo.
- [x] Test numeric entry, sliders and handle drags in both views, high zoom with panning, rotated cameras, Alt on release and a 22 mm bin using emulated touch.

| Reproduction | Expected and verified behavior |
| --- | --- |
| Change B01 width in Bin only to 179.3, 179.2, 157.2 and 156.4 mm in turn | A 21.9 mm gap is too small. A 22 mm or 44 mm gap offers rectangle and square. A 44.8 mm gap also allows an L. |
| Set B01 width to 100 and B03 width to 120 | Two openings measure 101.2 × 227.2 and 81.2 × 227.2 mm. |
| Use a 121.2 × 101.2 drawer with a 2 × 2 grid. In Shared divider set B01 and B04 widths to 29.2. In Bin only set B01–B04 depths to 44.2, 24.2, 44.2 and 64.2 | Three shallow strips together offer a 59.2 × 29.2 rectangle or 29.2 mm square. |
| Shrink B01 to 100 × 100 and add the proposed L. Repeat on B02. Set B07 width to 160 in Shared divider | B08 grows to 244 mm, B02 to 142 mm and B01 stays 100 mm. The inner corner stays in place and the opening remains filled. |

## 3. Verify real prints

- [x] Open a rectangular STL and an L-shaped STL in a slicer. Check the reported dimensions, bottom layer, walls, inside corners and any mesh repair warnings.
- [x] Print the neighboring test bins. The user reported that physical printing passed.
- [ ] Complete the print record with the printer model, material, nozzle size, actual dimensions of each bin and a note on how they fit side by side.
- [x] Replace the fixed 256 × 256 mm warning with configurable bed dimensions. Test a bin that fits only after a 90-degree rotation and one that exceeds both orientations.

OrcaSlicer 2.5.1 sliced a 30 × 40 × 12 mm rectangle and a 60 × 60 × 12 mm L with a 0.4 mm nozzle and 0.2 mm layers. The CLI reported no repair warnings. Toolpath extents including extrusion width matched both footprints. Both floors reached 2 mm at layer 10. Layers 11–60 had inner and outer contours consistent with 2 mm walls. The L retained its rounded inside corner. In the editor and both guides, a 202 × 227.2 mm bin needs rotation on a 256 × 210 bed and exceeds a 200 × 210 bed.

**Test kit targets.** The 62.8 × 42 × 16 mm drawer holds two bins in one row. Each bin has a nominal size of 30 × 40 × 12 mm at 100% scale, with a 5 mm corner radius. The design allows 1 mm at each side wall and 0.8 mm between bins.

## 4. Automate release checks

**Completed December 15, 2026.** Ran npm ci and npm run verify in an isolated checkout with the candidate files staged there. Git reported a Windows line-ending warning and an empty bundle diff. The browser checks compare every STL against the project mesh and read IDs and dimensions from both guides.

- [x] Run `npm ci`, `npm test` and `npm run build` in a clean checkout. Compare the tracked bundle using `git diff --exit-code -- index.html`. Check line endings if Windows reports a modified file with an empty diff.
- [x] Add a browser smoke test for the cases below. Verify the downloaded ZIP has one STL per bin, a readable PDF and an HTML guide with matching IDs.

## 5. Browser project library

- [x] Migrate the previous layout once, retain its original backup and reopen the last active project.
- [x] Show named projects with layout previews, bin counts, modification dates and an active indicator.
- [x] Create, open, rename, duplicate, download and confirm deletion. Keep Undo and Redo within the current project.
- [x] Autosave completed changes, report failures and protect against stale edits from another tab.

Verified on desktop and emulated phone screens in Chrome. A separate local HTTP test upgraded the previous build with an L-shaped bin, restarted Chrome and compared the recovered layout with the original. Offline tests include deletion of the last project, unavailable storage, an unreadable legacy save and a simulated full database.

## 6. Automatic releases

- [x] Prepare a GitHub Actions workflow for pushes and pull requests. Check workflow syntax and run the local verification suite.
- [x] Run the workflow on GitHub and test the release gate with an unapproved commit in an isolated repository.
- [x] Install the read-only updater on the home server and verify the public build through Cloudflare.

The [first automatic release](https://github.com/agent192007/trayform/actions/runs/51651421924) passed 25 unit tests and 13 offline Chrome scenarios. The server fetched the approved commit and the public HTTPS response matched the tracked page byte for byte. Isolated updater tests on Ubuntu and the home server covered a missing approval, a newer unapproved commit, concurrent runs, unchanged content, a rejected symlink and rollback after a simulated bad response.

## Quick regression checks

The appearance smoke test covers live System theme changes, explicit Light and Dark choices, persistence across reload, both editor views, the project library and the light print stylesheet.

Name dragging passed in offline Chrome with a mouse and simulated touch in both views. The browser tests also cover a full drawer, an exact-fit opening, snapping overrides, Escape, Undo, Redo and reload. Unit tests cover moving L-shaped bins and fitting bins into all four cutout orientations.

Fit preset checks passed in offline Chrome with keyboard and touch. They cover new and older projects, undo and redo, reload, inches, a rejected change on a 22 mm bin, and a Snug kit with matching STL and guide dimensions. Physical fit with the new clearances still needs a print check.

The desktop editor review fixes passed 29 unit tests and 22 offline Chrome scenarios. The browser checks include aligned All bins inputs in both themes, new-project setup, keyboard moves and focus, numeric errors, reset cancellation and Undo, WebGL fallback, project-named downloads, and ZIP and STL print-bed overrides.

Use a separate browser profile to preserve your own design. Start each row from **Drawer → Restore drawer and bins** in millimeters (610 × 460 × 80 mm). For the rows labeled **reference fit**, first set Custom to 1 mm at each drawer wall and 0.8 mm between bins.

| Action | Expected result |
| --- | --- |
| Inspect the initial 3 × 2 grid | Standard fit with six bins, each 203.07 × 229.7 × 50.8 mm |
| Choose **Bins → All bins → Bin clearances → Snug** | Both gaps become 0.1 mm and the six bins measure 203.2 × 229.85 × 50.8 mm. Undo restores Standard |
| Delete B05. Drag B01 into the opening, keep dragging diagonally into B06 and release | B01 stays in the last valid spot during the collision and after release. One Undo returns it to its starting corner |
| Shrink B01 to 100 × 100 mm. Drag its name into the opening in Top view and rotated 3D. Undo once | Only B01 moves. Its size and the gaps required around it are preserved. Undo restores the position before the last drag |
| Using **reference fit**, set B01 width to 100 in Bin only, then choose Add bin | Rectangle measures 101.33 × 228.6 mm. Square measures 101.33 × 101.33 mm |
| Using **reference fit**, repeat the width change, add an L-shaped bin, then choose Add bin again | Remaining opening measures 50.27 × 113.9 mm |
| Using **reference fit**, use Shared divider and set B01 width to 150 | B02 grows to 254.27 mm. B04 and B05 remain 202.13 mm wide |
| Using **reference fit**, repeat the shared width change and set B01 depth to 120 | B01 and B02 are 120 mm deep. B04 and B05 are 337.2 mm deep. B03 and B06 remain 228.6 mm deep |
| Set a 1 × 1 grid, delete the last bin, then Undo | Empty drawer disables print exports. Undo restores B01 |
| Set B04 height to 39 mm, then choose Layout → Remove all bins | Drawer settings stay unchanged. Undo restores six bins with B04 selected at 39 mm. Redo clears the drawer again |
| Save a project, clear the drawer, then open the saved JSON | All six bins return. One Undo restores the empty drawer |
