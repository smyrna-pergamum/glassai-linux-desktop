// Locating bundled resources and external commands.
"use strict";

const fs = require("fs");
const path = require("path");

// In a packaged app the Python package lives in resources/glassai; in a
// checkout it is the repository root.
function resourcesRoot() {
  if (process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, "glassai"))) {
    return process.resourcesPath;
  }
  return path.resolve(__dirname, "..", "..");
}

function which(command) {
  if (!command) return null;
  if (command.includes("/") || command.includes("\\")) {
    return fs.existsSync(command) ? command : null;
  }
  const exts = process.platform === "win32" ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";") : [""];
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext.toLowerCase());
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        /* keep looking */
      }
      if (ext) {
        const upper = path.join(dir, command + ext);
        if (fs.existsSync(upper)) return upper;
      }
    }
  }
  return null;
}

function python() {
  return which("python3") || which("python");
}

// The Python agent: the env that makes `python3 -m glassai.agent` importable.
function agentEnv() {
  const root = resourcesRoot();
  const existing = process.env.PYTHONPATH ? path.delimiter + process.env.PYTHONPATH : "";
  return { PYTHONPATH: root + existing, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1" };
}

// `glassai-agent` may not be on PATH (AppImage); fall back to python -m.
function resolveCommand(command, args = []) {
  if (command === "glassai-agent" && !which(command)) {
    const py = python();
    if (!py) return null;
    return { command: py, args: ["-m", "glassai.agent", ...args], env: agentEnv() };
  }
  const found = which(command);
  if (!found) return null;
  return { command: found, args, env: command === "glassai-agent" ? agentEnv() : {} };
}

// Built-in AI parts (scripts/fetch-vendor.js): resources/{bin/opencode,llama,models}
// in a package, vendor/ in a checkout.
function bundled(...parts) {
  if (process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, "glassai"))) {
    return path.join(process.resourcesPath, ...parts);
  }
  return path.join(path.resolve(__dirname, "..", ".."), "vendor", ...parts);
}

module.exports = { resourcesRoot, which, python, agentEnv, resolveCommand, bundled };
