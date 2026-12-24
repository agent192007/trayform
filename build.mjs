import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");
const js = await build({
  entryPoints: ["app.mjs"],
  bundle: true,
  minify: true,
  write: false,
});
const css = read("style.css").replace(
  "FONT",
  readFileSync(
    "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
    "base64",
  ),
);
writeFileSync(
  "index.html",
  read("template.html")
    .replace("STYLE", () => css)
    .replace("SCRIPT", () => js.outputFiles[0].text),
);
const notices = [
  "three",
  "lucide",
  "fflate",
  "@fontsource-variable/inter",
  "pdf-lib",
  "@pdf-lib/standard-fonts",
  "@pdf-lib/upng",
  "tslib",
  "pako",
]
  .map(
    (pkg) =>
      pkg +
      "\n" +
      read(
        "node_modules/" +
          pkg +
          "/LICENSE" +
          (pkg === "tslib"
            ? ".txt"
            : pkg === "pdf-lib" || pkg === "@pdf-lib/standard-fonts"
              ? ".md"
              : ""),
      ),
  )
  .join("\n\n");
writeFileSync(
  "index.html",
  (read("index.html") + "\n<!--\n" + notices.replaceAll("--", "- -") + "\n-->")
    .replaceAll("\r\n", "\n"),
);
