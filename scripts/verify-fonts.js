// Build guard: fail the build if the shipped site would render without DM Sans.
// Runs after `next build`. A failed build never deploys, so the last good
// deployment stays live instead of a site in the wrong font.
const fs = require("fs");
const path = require("path");

const OUT = process.argv[2] || path.join(__dirname, "..", "out");
const fail = (msg) => {
  console.error("\nFONT CHECK FAILED: " + msg + "\nBuild stopped so the previous deployment stays live.\n");
  process.exit(1);
};
const walk = (dir, ext, acc = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, acc);
    else if (p.endsWith(ext)) acc.push(p);
  }
  return acc;
};

if (!fs.existsSync(OUT)) fail("no out/ directory found.");
const cssDir = path.join(OUT, "_next", "static", "css");
if (!fs.existsSync(cssDir)) fail("no CSS directory in the build output.");
// Quotes are stripped so quoted and unquoted family names match the same way.
const css = walk(cssDir, ".css").map((f) => fs.readFileSync(f, "utf8")).join("\n").replace(/["']/g, "");

// 1. Every font class used on an <html> tag must be defined in the shipped CSS.
// Only pages rendered by Next.js are checked; standalone HTML files copied from
// public/ (attachments and the like) carry no site stylesheet and are skipped.
const pages = walk(OUT, ".html")
  .map((f) => ({ f, html: fs.readFileSync(f, "utf8") }))
  .filter((p) => p.html.includes("/_next/static/css/"));
if (!pages.some((p) => p.f === path.join(OUT, "index.html"))) fail("the homepage is missing from the build output.");
const classes = new Set();
for (const p of pages) {
  const tag = p.html.match(/<html[^>]*>/);
  const m = tag && tag[0].match(/__variable_[a-z0-9]+/);
  if (!m) fail("no font class on <html> in " + path.relative(OUT, p.f));
  classes.add(m[0]);
}
for (const c of classes) {
  const def = css.match(new RegExp("\\." + c + "\\s*\\{[^}]*\\}"));
  if (!def) fail("font class " + c + " is used by the HTML but missing from the CSS (stale build cache).");
  if (!/--font-dm-sans:/.test(def[0])) fail("font class " + c + " does not set --font-dm-sans.");
  const fam = def[0].match(/--font-dm-sans:\s*(__[A-Za-z0-9_]+)/);
  if (!fam) fail("could not read the font family from " + def[0]);
  // 2. That family must load real font files (normal and italic), not only a system-font stand-in.
  const faces = (css.match(/@font-face\s*\{[^}]*\}/g) || []).filter((r) => new RegExp("font-family:\\s*" + fam[1] + "\\s*[;}]").test(r));
  for (const style of ["normal", "italic"]) {
    if (!faces.some((r) => new RegExp("font-style:\\s*" + style).test(r) && /url\([^)]+\.woff2\)/.test(r))) {
      fail("no " + style + " DM Sans font file declared for " + fam[1] + ".");
    }
  }
  for (const face of faces) {
    for (const m of face.matchAll(/url\(([^)]+\.woff2)\)/g)) {
      const file = path.join(OUT, m[1]);
      if (!fs.existsSync(file) || fs.statSync(file).size < 10000) fail("font file missing or truncated: " + m[1]);
    }
  }
}
console.log("Font check passed: " + pages.length + " pages, DM Sans normal and italic shipped.");
