#!/usr/bin/env node
// Copies the offline front-end assets (Lucide icons, Inter font) out of
// node_modules into ui/vendor so the shell never needs a CDN at runtime.
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const vendor = path.join(root, "ui", "vendor");
fs.mkdirSync(vendor, { recursive: true });

function copy(from, to) {
  const src = path.join(root, "node_modules", from);
  if (!fs.existsSync(src)) {
    console.warn(`[vendor] missing ${from} — run npm install`);
    return;
  }
  fs.cpSync(src, path.join(vendor, to), { recursive: true });
}

copy("lucide/dist/umd/lucide.min.js", "lucide.min.js");

const interDir = path.join(vendor, "inter");
fs.mkdirSync(interDir, { recursive: true });
copy("@fontsource-variable/inter/files", "inter/files");
const css = path.join(root, "node_modules", "@fontsource-variable/inter/index.css");
if (fs.existsSync(css)) fs.copyFileSync(css, path.join(interDir, "inter.css"));
console.log("[vendor] ui/vendor ready");
