# Trayform developer handoff

Trayform is an offline drawer organizer for 3D printing. The goal is to match the useful editing behavior of [STL Buddy’s drawer organizer](https://stlbuddy.com/drawer-organizer) while keeping design and export local. The [README](README.md) covers the controls and the [roadmap](ROADMAP.md) lists work still to do.

**GitHub carries the app and its source. Your current drawer design lives in the browser on the original PC.** See the transfer steps below before retiring that PC.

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

The app saves one layout under the local storage key `trayform` when browser storage is available. Browser profiles, file paths, `localhost` and `127.0.0.1` can have separate copies. The ZIP contains printable parts and guides. It cannot reopen a design for editing.

1. On the original PC, open the exact tab or address that shows the desired layout. In Chrome or Edge press F12, open **Application → Storage → Local storage**, and select the page’s origin.
2. Copy the complete **Value** of the `trayform` row into a plain text file named `my-drawer.json`. Keep it outside the repository. Transfer it privately to the other PC. If the row is absent, check the address and browser profile before closing the original page.
3. On the new PC, start the same app version and open the local URL above. Back up any existing `trayform` value there first. With only one Trayform tab open, replace the row’s value with the JSON text from your own file and press Enter. Reload the page.
4. Compare the drawer dimensions, bin count and several bin sizes before continuing. Keep the original backup. A malformed value can prevent loading. Restore the previous value or remove only the `trayform` key and reload to return to defaults.

Undo history, camera position and display units are session settings. The manual transfer moves the layout only.

## Where to change things

| File | Responsibility |
| --- | --- |
| [app.mjs](app.mjs) | Form controls, live drafts, validation on commit, 80-step undo history, local storage and ZIP downloads |
| [layout.mjs](layout.mjs) | Physical dimensions, grids, shared dividers, snapping, collisions and gap proposals |
| [preview.mjs](preview.mjs) | Three.js camera, bin selection and mapping pointer movement to dimensions |
| [model.mjs](model.mjs) | Rounded outlines, printable shell geometry shared with the preview and binary STL export |
| [guide.mjs](guide.mjs) | Numbered diagrams, dimensions and PDF/HTML guides |
| [template.html](template.html), [style.css](style.css) | Source markup and styling |
| [build.mjs](build.mjs), [serve.mjs](serve.mjs) | Offline bundling and optional local server |
| [test.mjs](test.mjs) | Geometry, fit, interaction math, placement and guide tests |

Dimensions are stored in millimeters. X increases to the right and Y toward the drawer front. Each bin footprint includes half the gap on each side. Use `size(s, b)` for printable dimensions. The selection `s.i` indexes the array, while `b.id` identifies a print file. A deleted ID can be reused. An L-shaped bin stores a corner cutout and `parts()` splits it into two rectangles for collision checks.

## Verify and hand off changes

Run `npm test` and rebuild. For an optional check of a real exported kit, set `$env:KIT` to the full path of a Trayform ZIP, run `npm test`, then run `Remove-Item Env:KIT` to clear the variable. The ZIP check is skipped when the variable is unset.

Review `git status` and `git diff --stat`. Stage the changed source, tests and rebuilt `index.html` together for app changes. Include `package-lock.json` when dependencies change. Commit, push and confirm the branch is up to date with its remote before switching PCs. Leave `node_modules` and personal drawer backups out of Git.
