import { readFileSync, writeFileSync, statSync } from "node:fs";
import assert from "node:assert/strict";

function update(file, from, to) {
  const path = "_site/" + file;
  const html = readFileSync(path, "utf8");
  assert.equal(html.split(from).length, 2, "Expected one marker in " + path);
  writeFileSync(
    path,
    html.replace(from, () => to),
  );
}
const nav = `<nav aria-label="Project links">
<a href="watch/">Watch demo · 2:10</a>
<a href="immortal/">Four crashes</a>
<a href="forkline/">Forkline 3.1</a>
<a href="https://github.com/zalana28/xorath">GitHub</a>
</nav>`;
update("index.html", "<span>Boxd Frankfurt · Offline replay</span>", nav);
update(
  "index.html",
  "</style>",
  `header nav{display:flex;flex-wrap:wrap;gap:0 20px;align-items:center}
header nav a{min-height:44px;display:inline-flex;align-items:center;font-size:15px}
header nav a:first-child{font-weight:700}
@media(max-width:540px){header nav{display:grid;grid-template-columns:auto auto;gap:0 12px}header nav a{font-size:14px}header{padding:12px 0}}
</style>`,
);
update("video/index.html", 'href="../"', 'href="../forkline/"');
for (const entry of [
  "index.html",
  "last-writer.mp4",
  "preview.png",
  "font.css",
  "OFL.txt",
])
  assert(statSync("_site/watch/" + entry).size > 0);
for (const name of ["immortal", "forkline", "phoenix", "multiverse", "video"])
  assert(statSync("_site/" + name + "/index.html").size > 0);
