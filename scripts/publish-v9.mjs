// Keep signed offline HTML unchanged. Only the Pages copies have web navigation.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.argv[2] || "_site");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const save = (path, data) => writeFileSync(resolve(root, path), data);
function update(text, marker, replacement) {
  assert.equal(
    text.split(marker).length,
    2,
    "Missing or repeated marker " + marker,
  );
  return text.replace(marker, () => replacement);
}

// The original v8 scripts expect "replay/" relative to the old public root.
const old = read("index.html");
assert(old.includes("XØRATH v8.0 PARADOX"));
mkdirSync(resolve(root, "v8"));
const backup = update(old, "<head>", '<head>\n    <base href="../" />')
  .replaceAll('href="#', 'href="v8/#')
  .replace('href="./"', 'href="v8/"');
save("v8/index.html", backup);
save(
  "paradox/index.html",
  read("paradox/index.html").replaceAll('href="../"', 'href="../v8/"'),
);

const original = read("v9/index.html");
for (const [file, prefix, home] of [
  ["index.html", "v9/", ""],
  ["v9/index.html", "", "../"],
]) {
  let html = update(
    original,
    "</head>",
    `
    <meta name="description" content="Follow a payment through eight Virtax VMs, inspect 12 controller crashes and check the winner on Boxd." />
    <meta property="og:image" content="https://zalana28.github.io/xorath/v9/decision.png" />
    <style>
      header a,footer a {display:inline-flex;align-items:center;min-height:46px;color:var(--mint);font-weight:650;text-underline-offset:4px}
      header a {background:var(--mint);color:var(--dark);gap:9px;border-radius:7px;padding:9px 14px;text-decoration:none}
      header #film-link{background:none;border:1px solid #649788;color:var(--mint)}header .bar{flex-wrap:wrap}header #film-link:hover{background:#193e30}header a:hover {background:var(--text)}
      a:focus-visible {outline:3px solid var(--amber);outline-offset:3px}
      footer .bar {gap:0 22px}
      @media(max-width:650px){header{gap:10px}header .bar:last-child{width:100%;justify-content:start}header a {font-size:.9rem;padding:8px 10px}}
    </style>
  </head>`,
  );
  html = update(
    html,
    '<button id="export"',
    `<a id="rescue-link" href="${prefix}recovery/">Try failover</a><a id="film-link" href="${prefix}watch/"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 1L13 7 2 13Z" fill="currentColor"/></svg>Watch 60s</a><button id="export"`,
  );
  html = update(
    html,
    "<footer>",
    `<footer><div class="bar">
    <a href="https://github.com/zalana28/xorath">GitHub</a>
    <a href="https://github.com/zalana28/xorath/tree/main/resurrection/evidence">Run evidence</a>
    <a href="${prefix}demo.mp4">MP4</a>
    <a href="${home}v8/">v8 archive</a>
    </div>`,
  );
  html = html.replace(
    /Synthetic payments · Offline\s+replay/,
    "Synthetic payments · Recorded replay",
  );
  save(file, html);
}
