# Trayform

**Continuing on another PC?** Start with [INFO.md](INFO.md) for setup, saved layouts and the code map. See [ROADMAP.md](ROADMAP.md) for proposed next tasks and acceptance tests.

Open index.html in a WebGL 2 browser for the interactive preview. All code, fonts and icons are bundled locally. If the preview cannot start, the numeric editor, project library, backups and guides are still available.

Choose **More (⋯) → About Trayform** for an overview, backup instructions and optional support links. These links also appear after each kit download starts. Choose **Don’t show this again** to hide future export prompts in this browser.

Use **More (⋯) → Theme** to choose **Light**, **Dark** or **System**. The browser remembers your choice across projects. **System** follows your device’s appearance.

## Save and reopen a design

Click the project name in the header to open **My Projects**. Choose **New project** and enter a name. Trayform saves completed edits automatically and reopens the last active project. Wait for **Saved** before closing the tab. Your previous single browser save appears as **Recovered project** on first use.

Use **My Projects** to open a preview, rename a design, duplicate it before experimenting or delete it after confirmation. Switching projects clears Undo and Redo. Deleting the last project starts a fresh default drawer.

**Projects stay in this browser on this device.** Other browsers, profiles, website addresses and local files can have separate libraries. Clearing site data or ending a private session can erase projects. Open **More (⋯)** for **Download JSON** and **Import JSON**. If saving fails, download the current design before reloading.

To bring a backup into the library, create a new project first. **Import JSON** replaces the active layout and can be undone during the same session. Files up to 4 MiB are accepted. Invalid files and unsupported versions leave the current design unchanged. See [transfer instructions](INFO.md#move-an-editable-drawer-design).

Use **Export ZIP** for printing. The ZIP takes the project name, for example **Kitchen drawer.zip**, and contains printable parts and guides. Trayform flags parts that need turning and asks before downloading parts that exceed the configured print bed. Keep the project’s JSON backup for future edits.

## Drawer organizer feature comparison

Compared with the signed-out editor at https://stlbuddy.com/drawer-organizer. These are the behaviors implemented locally.

| Area | Local controls and behavior |
| --- | --- |
| Drawer | New projects open in Drawer setup. Choose mm or inches, then measure between the inside walls. Enter dimensions or use sliders and W, D, H handles. Footprints scale proportionally. Reducing drawer height leaves 1 mm above the bins. |
| Layout | Choose 1–48 columns and rows subject to a minimum 22 mm outside size. Changing counts rebuilds the grid. Reset grid restores equal footprints. Undo recovers the previous arrangement. |
| Selection | Click a bin, its number, the layout list or the bin selector. The bottom bar shows outside width, depth and height. |
| Moving | Drag a name such as **B01** in Top view or 3D view. With a bin name focused, use the arrow keys to move it 1 mm at a time or Shift+arrow for 10 mm. In a full drawer, shrink or delete a bin first. Neighbors stay fixed even in Shared divider mode. Hold Alt or turn off snapping for precise dragging. Escape cancels a drag. Undo reverses one move. |
| Bin only | Drag any one edge in either view to create gaps. The opposite edge stays in place. Nearby edges snap unless you hold Alt or disable snapping. |
| Shared divider | Move touching bins on both sides. A staggered row can connect multiple bins. Bins meeting only at a corner stay put. |
| Heights | Drag H or use the height field or slider. Individual overrides survive changes to the default. Set a height back to the default to clear its override. |
| Adding | Shrink or delete a bin. Choose Add bin, then a numbered opening on the drawer or in the list. Preview Rectangle, Square or L-shaped. Each arm of a new L needs at least 22 mm of printable width. Confirm with Add bin or cancel. A square can later be resized independently. |
| Deleting | Delete bin keeps the other numbers stable. The next bin reuses the lowest free number. |
| Clearing the drawer | Confirm **Layout → Remove all bins** to clear the layout and keep the drawer settings. One Undo restores the full arrangement and selection. Use Add bin to start fresh or Reset grid to refill the drawer. |
| Fit | Open **Bin clearances** from Drawer setup or **Bins → All bins**. Snug, Standard and Loose set both gaps to 0.1, 0.2 and 0.4 mm respectively, with 2 mm bin walls and floors. Custom lets you edit all four values. |
| Print bed | Set usable width and depth in **Drawer → Print bed**. Defaults are 256 × 256 mm. This browser remembers your printer settings separately from the drawer project. Allow room for brims and printer exclusions. |
| Camera | Switch between 3D and overhead views, orbit by dragging in 3D, right-drag to pan, scroll to zoom or use the zoom and reset buttons. |
| History | Undo and redo buttons or Ctrl+Z and Ctrl+Shift+Z. History lasts for the current session. |
| Guide | View a numbered map with drawer front marked and a parts list. Print or download a PDF. Both guides flag bins requiring a 90° turn in the slicer or exceeding the bed in both orientations. |
| Export | **Bin STL** saves one binary STL in millimeters. **Export ZIP** downloads one STL per bin, Guide.pdf and Guide.html. |

## Verification and limits

New projects and **Drawer → Restore drawer and bins** use Standard fit in a 610 × 460 × 80 mm drawer with six bins measuring approximately 203.07 × 229.7 × 50.8 mm each. Existing projects retain their fit. The drawer-wall gap is measured per side and the bin gap is measured between neighboring outside faces. Choose Custom to keep and adjust both gaps and bin thicknesses. One Undo reverses a preset change.

For comparison with the original reference, use a 609.6 × 457.2 mm drawer with three columns, two rows and Custom fit set to 1 mm at each wall and 0.8 mm between bins. This yields 202 × 227.2 mm bins. Setting B01 to 100 mm wide leaves a 101.2 mm opening. Adding an L there leaves a 50.2 × 113.2 mm space. In a fresh grid with Shared divider, changing B01 to 150 mm wide makes B02 254 mm wide and leaves the next row unchanged.

The original kit required sign-in. Its exact file contents and mesh construction were not compared. Trayform uses its own rounded geometry, snap threshold and gap search. Complex openings may be split into different choices. Always check slicer results, printer dimensions and physical fit before printing a full set.

## Development

Run `npm run build` after editing and include the regenerated `index.html` in your commit. The [GitHub Actions workflow](.github/workflows/release.yml) tests branch pushes and pull requests to `main`. Only a passing `main` commit is eligible for the [live site](https://trayform.pranesh.co.in/). See the [deployment guide](INFO.md#automatic-deployment).

Use `npm run smoke` with Chrome installed to check the offline build. See [release checks](INFO.md#verify-and-hand-off-changes) for the full procedure.

Use npm ci, npm test and npm run build to regenerate index.html. npm start optionally serves it at http://127.0.0.1:4173/. Reload after rebuilding.

- layout.mjs handles fit, resizing and available space.
- project.mjs reads and validates saved layouts and writes versioned project files.
- model.mjs builds closed meshes for preview and STL.
- preview.mjs renders the drawer and handles pointer gestures.
- guide.mjs generates placement maps and PDF files.
- app.mjs, template.html and style.css implement the editor and downloads.
