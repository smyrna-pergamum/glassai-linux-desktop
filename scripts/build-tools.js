// Build the bundled system tools: tools/<id>/ (Vite projects) → ui/tools/<id>/
//   node scripts/build-tools.js            all tools
//   node scripts/build-tools.js muster     one tool
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "tools");
const OUT = path.join(ROOT, "ui", "tools");

async function main() {
  const { build } = await import("vite");
  const only = process.argv.slice(2);
  const ids = fs
    .readdirSync(SRC)
    .filter((d) => fs.existsSync(path.join(SRC, d, "index.html")))
    .filter((d) => !only.length || only.includes(d));
  for (const id of ids) {
    const root = path.join(SRC, id);
    console.log(`==> ${id}`);
    await build({
      root,
      base: "./",
      configFile: false,
      logLevel: "warn",
      publicDir: fs.existsSync(path.join(root, "public")) ? path.join(root, "public") : false,
      build: {
        outDir: path.join(OUT, id),
        emptyOutDir: true,
        target: "chrome120",
        chunkSizeWarningLimit: 4000,
        sourcemap: false,
      },
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
