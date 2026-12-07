// Talks to the Python agent bridge (glassai/agent/bridge.py) over JSON lines.
"use strict";

const { spawn } = require("child_process");
const { python, agentEnv, resourcesRoot } = require("./paths");

class AgentBridge {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.proc = null;
    this.buffer = "";
  }

  ensure() {
    if (this.proc && this.proc.exitCode === null) return true;
    const py = python();
    if (!py) {
      this.onMessage({ type: "error", text: "python3 bulunamadı; sistem ajanı için python3 kurun." });
      return false;
    }
    this.proc = spawn(py, ["-m", "glassai.agent.bridge"], {
      cwd: resourcesRoot(),
      env: { ...process.env, ...agentEnv() },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk) => {
      this.buffer += chunk;
      let i;
      while ((i = this.buffer.indexOf("\n")) >= 0) {
        const line = this.buffer.slice(0, i).trim();
        this.buffer = this.buffer.slice(i + 1);
        if (!line) continue;
        try {
          this.onMessage(JSON.parse(line));
        } catch {
          this.onMessage({ type: "event", kind: "output", payload: line });
        }
      }
    });
    let stderr = "";
    this.proc.stderr.on("data", (d) => (stderr = (stderr + d).slice(-2000)));
    this.proc.on("exit", (code) => {
      if (code) this.onMessage({ type: "error", text: `Ajan köprüsü kapandı (kod ${code}). ${stderr.slice(-400)}` });
      this.proc = null;
    });
    this.proc.on("error", (err) => this.onMessage({ type: "error", text: err.message }));
    return true;
  }

  send(message) {
    if (!this.ensure()) return false;
    this.proc.stdin.write(JSON.stringify(message) + "\n");
    return true;
  }

  stop() {
    if (this.proc) {
      try {
        this.proc.stdin.end();
        this.proc.kill();
      } catch {
        /* ignore */
      }
    }
    this.proc = null;
  }
}

module.exports = { AgentBridge };
