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
<a href="../watch/">Watch demo · 2:10</a>
<a href="../immortal/">Four crashes</a>
<a href="../forkline/">Forkline 3.1</a>
<a href="../v8/">PARADOX v8</a>
</nav>`;
update(
  "last-writer/index.html",
  "<span>Boxd Frankfurt · Offline replay</span>",
  nav,
);
update(
  "last-writer/index.html",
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
update("watch/index.html", 'href="../"', 'href="../last-writer/"');
update(
  "replay/index.html",
  "<span>Boxd Frankfurt · Offline replay</span>",
  '<span>Recorded on Boxd · <a href="../v8/">vmfork() home</a> · <a href="../paradox/">Watch demo</a></span>',
);
update(
  "replay/index.html",
  "</body>",
  `<script>
function routeReplay(){
 const match=location.hash.match(/^#(forks|ghosts|failures|questions)(?:-([0-7]))?$/)
 const view=match?match[1]:'forks'
 document.querySelector('[data-view="'+view+'"]').click()
 if(view==='forks' && match?.[2]!==undefined){
   const size=document.getElementById('py-size')
   size.value='1'
   size.dispatchEvent(new Event('change'))
   document.querySelectorAll('#py-list button')[Number(match[2])].click()
 }
}
routeReplay()
addEventListener('hashchange',routeReplay)
for(const navLink of document.querySelectorAll('nav [data-view]')){
 navLink.addEventListener('click',()=>history.replaceState(null,'','#'+navLink.dataset.view))
}
</script></body>`,
);
