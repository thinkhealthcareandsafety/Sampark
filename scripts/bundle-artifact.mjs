// Copies the static export into out-artifact/ with no "_"-prefixed paths
// (some hosts, like claude.ai artifacts, reserve them). Rewrites references to match.
import fs from "node:fs";
import path from "node:path";

const src = "out", dst = "out-artifact";
const keep = (p) => p === "index.html" || p === "icon.svg" || p.startsWith("_next/") || p.startsWith("ocr/");
const rename = (p) => p.split("/").map((seg) => (seg === "_next" ? "app" : seg.startsWith("_") ? "x" + seg : seg)).join("/");

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else files.push(path.relative(src, full).split(path.sep).join("/"));
  }
})(src);

const chosen = files.filter(keep);
const underscored = [...new Set(chosen.flatMap((p) => p.split("/").filter((s) => s.startsWith("_") && s !== "_next")))];

fs.rmSync(dst, { recursive: true, force: true });
for (const p of chosen) {
  const out = path.join(dst, rename(p));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (/\.(html|js|css|txt)$/.test(p) && !p.startsWith("ocr/")) {
    let s = fs.readFileSync(path.join(src, p), "utf8");
    s = s.replaceAll("_next/", "app/");
    for (const u of underscored) s = s.replaceAll(u, "x" + u);
    fs.writeFileSync(out, s);
  } else fs.copyFileSync(path.join(src, p), out);
}
console.log(`${chosen.length} files → ${dst}/`);
