# Trayform developer handoff

Trayform is an offline drawer organizer for 3D printing. The goal is to match the useful editing behavior of [STL Buddy’s drawer organizer](https://stlbuddy.com/drawer-organizer) while keeping design and export local. The [README](README.md) covers the controls and the [roadmap](ROADMAP.md) lists work still to do.

**GitHub carries the app and its source.** Save a project file before switching PCs so you can keep editing your drawer.

## Start on a new PC

To use the app, open the repository’s `index.html` in a browser with WebGL 2. That one file works offline. To edit the source, install Git and Node.js with npm. The original Windows setup used Node 26.12.1 and npm 11.20.0.

Sign in to GitHub with access to the private [agent192007/trayform](https://github.com/agent192007/trayform) repository when Git prompts. From a folder where you keep projects, run these commands in PowerShell.

```powershell
git clone https://github.com/agent192007/trayform.git
cd trayform
npm ci
npm test
npm run build
npm start
```

Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/). Keep that terminal running and use a second terminal for edits and tests. Ctrl+C stops the server. If you already have a clone, check `git status` and use `git pull --ff-only` on a clean `main` in place of cloning again.

The server serves only the built page at `/`. **Edit the source files, run `npm run build`, then refresh the page.** There is no automatic rebuild. The build replaces `index.html`, including bundled JavaScript, CSS, fonts and license notices.

## Move an editable drawer design

The project library lives in the browser's IndexedDB database `trayform-projects`. The `projects` store contains named layouts with revisions and modification times. The `settings` store remembers the active ID. The first successful initialization copies the old `localStorage.trayform` layout and leaves the original intact as a one-time backup. Subsequent edits update IndexedDB only. Print bed settings remain separate.

1. Open the layout on the original PC and choose **Download JSON**. Transfer the downloaded JSON file to the other PC.
2. On the destination PC, choose **My Projects → New project**, name the project and use **Import JSON**. Import replaces the active layout. Undo restores the previous design during this session.
3. Check the selected bin, dimensions and placement guide. Save another copy after making edits. Browser autosave does not update the downloaded file.

If the original app predates **Save project**, copy the full `trayform` value from **Developer Tools → Application → Local storage** into a plain text JSON file and open it in the updated editor. Undo history, camera position and display units stay in the current session.

Import accepts files up to 4 MiB. If browser storage fails or another tab has changed the same project, autosave stops. Use **Download JSON** before reloading to preserve unsaved edits. Back up any unreadable legacy storage value before attempting recovery.

## Where to change things

| File | Responsibility |
| --- | --- |
| [app.mjs](app.mjs) | Form controls, live drafts, validation on commit, 80-step undo history, local storage and ZIP downloads |
| [project.mjs](project.mjs) | Versioned JSON project files, legacy layout migration and validation |
| [library.mjs](library.mjs) | IndexedDB initialization, atomic project changes and revision checks |
| [gallery.mjs](gallery.mjs) | Project gallery, thumbnails, names, actions and save status |
| [bed.mjs](bed.mjs) | Tests both footprint orientations. Browser preference `trayform.printBed` stores width and depth in millimeters. |
| [layout.mjs](layout.mjs) | Physical dimensions, grids, shared dividers, bin movement, snapping, collisions and gap proposals |
| [preview.mjs](preview.mjs) | Three.js camera, bin selection, resize handles and conversion of name drags to drawer coordinates |
| [model.mjs](model.mjs) | Rounded outlines, printable shell geometry shared with the preview and binary STL export |
| [guide.mjs](guide.mjs) | Numbered diagrams, dimensions and PDF/HTML guides |
| [template.html](template.html), [style.css](style.css) | Source markup and styling |
| [build.mjs](build.mjs), [serve.mjs](serve.mjs) | Offline bundling and optional local server |
| [smoke.mjs](smoke.mjs) | Isolated offline Chrome tests including simulated touch input, project transfer and downloaded kits |
| [test.mjs](test.mjs) | Geometry, fit, interaction math, placement and guide tests |

Dimensions are stored in millimeters. X increases to the right and Y toward the drawer front. Each bin footprint includes half the gap on each side. Use `size(s, b)` for printable dimensions. The selection `s.i` indexes the array, while `b.id` identifies a print file. A deleted ID can be reused. An L-shaped bin stores a corner cutout and `parts()` splits it into two rectangles for collision checks.

## Verify and hand off changes

On a fresh checkout with Chrome installed, run `npm ci` then `npm run verify`. This runs the unit tests, rebuilds the offline file, checks `git diff --exit-code -- index.html` against the Git index and runs the browser suite. During development, use `npm run build` then `npm run smoke` to test a changed bundle before staging. Tests run against the local file in temporary profiles with networking disabled. Set `TRAYFORM_BROWSER` to `msedge` for installed Edge.

Run `npm test` and rebuild. For an optional check of a real exported kit, set `$env:KIT` to the full path of a Trayform ZIP, run `npm test`, then run `Remove-Item Env:KIT` to clear the variable. The ZIP check is skipped when the variable is unset.

Review `git status` and `git diff --stat`. Stage the changed source, tests and rebuilt `index.html` together for app changes. Include `package-lock.json` when dependencies change. Commit, push and confirm the branch is up to date with its remote before switching PCs. Leave `node_modules` and personal drawer backups out of Git.
