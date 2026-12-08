#!/usr/bin/env node
// Downloads the parts of the built-in AI that are too big for git into vendor/:
//   vendor/bin/opencode           OpenCode agent runtime (the System Agent)
//   vendor/llama/                 llama.cpp's llama-server, CPU build, with its libraries
//   vendor/models/<file>.gguf     Qwen3 1.7B, the model that ships with GlassAI
// Every download is pinned and checked.  Files already in place are kept.
// Runs on the Linux build host before electron-builder (npm run dist).
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const VENDOR = path.join(ROOT, "vendor");

const OPENCODE = {
  version: "1.19.6",
  url: "https://registry.npmjs.org/opencode-linux-x64/-/opencode-linux-x64-1.19.6.tgz",
  sha256: "378f7ba827c63e61390e35b9b26336c56b202bfe71a531cd10b488da771321ff",
};
const LLAMA = {
  build: "b13070",
  url: "https://github.com/ggml-org/llama.cpp/releases/download/b13070/llama-b13070-bin-ubuntu-x64.tar.gz",
  sha256: "868b606175d1022de0c6c8119748af9718ea63de8b92408075f12706a4191792",
};
const MODEL = {
  file: "Qwen3-1.7B-Q4_K_M.gguf",
  url: "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf",
  sha256: "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897",
};

function sha256(file) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  const buf = Buffer.alloc(8 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return hash.digest("hex");
}

async function download(url, target, expected) {
  if (fs.existsSync(target) && sha256(target) === expected) return target;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  console.log(`  indiriliyor: ${url}`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const part = target + ".part";
  const out = fs.createWriteStream(part);
  const total = Number(res.headers.get("content-length") || 0);
  let done = 0;
  let shown = 0;
  for await (const chunk of res.body) {
    out.write(chunk);
    done += chunk.length;
    if (total && done - shown > total / 10) {
      shown = done;
      process.stdout.write(`  %${Math.round((done / total) * 100)}\n`);
    }
  }
  await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  const got = sha256(part);
  if (got !== expected) {
    fs.rmSync(part, { force: true });
    throw new Error(`${path.basename(target)}: sağlama toplamı tutmadı (${got})`);
  }
  fs.renameSync(part, target);
  return target;
}

function untar(archive) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glassai-vendor-"));
  execFileSync("tar", ["xzf", archive, "-C", dir]);
  return dir;
}

async function opencode() {
  const bin = path.join(VENDOR, "bin", "opencode");
  const stamp = bin + ".version";
  if (fs.existsSync(bin) && fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === OPENCODE.version) return;
  console.log(`OpenCode ${OPENCODE.version}`);
  const tgz = await download(OPENCODE.url, path.join(VENDOR, "cache", "opencode.tgz"), OPENCODE.sha256);
  const dir = untar(tgz);
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.copyFileSync(path.join(dir, "package", "bin", "opencode"), bin);
  fs.chmodSync(bin, 0o755);
  fs.writeFileSync(stamp, OPENCODE.version + "\n");
  fs.rmSync(dir, { recursive: true, force: true });
}

async function llama() {
  const out = path.join(VENDOR, "llama");
  const stamp = path.join(out, "BUILD");
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === LLAMA.build) return;
  console.log(`llama.cpp ${LLAMA.build}`);
  const tgz = await download(LLAMA.url, path.join(VENDOR, "cache", "llama.tgz"), LLAMA.sha256);
  const dir = untar(tgz);
  const src = fs.readdirSync(dir).map((d) => path.join(dir, d)).find((d) => fs.existsSync(path.join(d, "llama-server")));
  if (!src) throw new Error("llama-server arşivde yok");
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  // llama-server plus the libraries it loads (by soname: libX.so / libX.so.1).
  // copyFileSync follows the archive's symlinks, so the result has none.
  for (const name of fs.readdirSync(src)) {
    if (name === "llama-server" || name === "LICENSE" || /\.so(\.\d+)?$/.test(name)) {
      fs.copyFileSync(path.join(src, name), path.join(out, name));
    }
  }
  fs.chmodSync(path.join(out, "llama-server"), 0o755);
  fs.writeFileSync(stamp, LLAMA.build + "\n");
  fs.rmSync(dir, { recursive: true, force: true });
}

async function model() {
  console.log(`Model ${MODEL.file}`);
  await download(MODEL.url, path.join(VENDOR, "models", MODEL.file), MODEL.sha256);
}

(async () => {
  if (process.platform !== "linux") {
    console.log("fetch-vendor: yalnızca Linux derlemesinde gerekir, atlandı.");
    return;
  }
  await opencode();
  await llama();
  await model();
  console.log("vendor/ hazır.");
})().catch((err) => {
  console.error(`fetch-vendor: ${err.message}`);
  process.exit(1);
});
