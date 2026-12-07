// Minimal MCP (Model Context Protocol) stdio client: newline-delimited JSON-RPC.
"use strict";

const { spawn } = require("child_process");
const { resolveCommand } = require("./paths");

const PROTOCOL_VERSION = "2025-06-18";
const MAX_RESULT = 12000;

class MCPError extends Error {}

class MCPClient {
  constructor(name, command, args = [], env = {}) {
    this.name = name;
    this.command = command;
    this.args = args;
    this.env = env;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = "";
    this.stderr = "";
    this.tools = [];
  }

  async start(timeoutMs = 25000) {
    const resolved = resolveCommand(this.command, this.args);
    if (!resolved) throw new MCPError(`'${this.command}' bulunamadı. MCP sunucusu '${this.name}' başlatılamıyor.`);
    this.proc = spawn(resolved.command, resolved.args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...resolved.env, ...this.env },
    });
    this.proc.on("error", (err) => this._failAll(new MCPError(`'${this.name}' başlatılamadı: ${err.message}`)));
    this.proc.on("exit", (code) =>
      this._failAll(new MCPError(`'${this.name}' kapandı (kod ${code}). ${this.stderr.slice(-300)}`))
    );
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk) => this._onData(chunk));
    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", (chunk) => {
      this.stderr = (this.stderr + chunk).slice(-4000);
    });
    await this.request(
      "initialize",
      {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "glassai-desktop", version: "0.4.0" },
      },
      timeoutMs
    );
    this.notify("notifications/initialized", {});
    const listed = await this.request("tools/list", {}, timeoutMs);
    this.tools = (listed && listed.tools) || [];
  }

  _onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line.startsWith("{")) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.id !== undefined && this.pending.has(message.id)) {
        const { resolve, reject, timer } = this.pending.get(message.id);
        clearTimeout(timer);
        this.pending.delete(message.id);
        if (message.error) reject(new MCPError(`'${this.name}': ${message.error.message || JSON.stringify(message.error)}`));
        else resolve(message.result);
      }
    }
  }

  _failAll(error) {
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
  }

  _send(message) {
    if (!this.proc || this.proc.exitCode !== null) throw new MCPError(`'${this.name}' çalışmıyor.`);
    this.proc.stdin.write(JSON.stringify(message) + "\n");
  }

  request(method, params = {}, timeoutMs = 60000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new MCPError(`'${this.name}': '${method}' zaman aşımına uğradı.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this._send({ jsonrpc: "2.0", id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params = {}) {
    try {
      this._send({ jsonrpc: "2.0", method, params });
    } catch {
      /* ignore */
    }
  }

  async callTool(name, args) {
    const result = await this.request("tools/call", { name, arguments: args || {} }, 300000);
    return flattenToolResult(result);
  }

  close() {
    if (this.proc && this.proc.exitCode === null) {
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

function flattenToolResult(result) {
  if (!result || typeof result !== "object") return String(result ?? "");
  const chunks = [];
  for (const item of result.content || []) {
    if (item && item.type === "text") chunks.push(item.text || "");
    else chunks.push(JSON.stringify(item));
  }
  let text = chunks.join("\n") || JSON.stringify(result);
  if (result.isError) text = `HATA: ${text}`;
  return text.length > MAX_RESULT ? text.slice(0, MAX_RESULT) + "…" : text;
}

const safeName = (text) => String(text).replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "tool";

class MCPToolbox {
  constructor(servers) {
    this.servers = servers;
    this.clients = new Map();
    this.map = new Map();
    this.errors = [];
  }

  async open() {
    await Promise.all(
      this.servers.map(async (server) => {
        const client = new MCPClient(server.name, server.command, server.args);
        try {
          await client.start();
          this.clients.set(server.name, client);
          for (const tool of client.tools) {
            const qualified = `${safeName(server.name)}__${safeName(tool.name || "tool")}`.slice(0, 64);
            this.map.set(qualified, { client, tool: tool.name });
          }
        } catch (err) {
          client.close();
          this.errors.push(err.message);
        }
      })
    );
  }

  definitions() {
    const defs = [];
    for (const server of this.servers) {
      const client = this.clients.get(server.name);
      if (!client) continue;
      for (const tool of client.tools) {
        defs.push({
          type: "function",
          function: {
            name: `${safeName(server.name)}__${safeName(tool.name || "tool")}`.slice(0, 64),
            description: `[${server.name}] ${tool.description || tool.name}`.slice(0, 1000),
            parameters: tool.inputSchema || { type: "object", properties: {} },
          },
        });
      }
    }
    return defs;
  }

  async call(qualified, args) {
    const entry = this.map.get(qualified);
    if (!entry) return `Bilinmeyen araç: ${qualified}`;
    try {
      return await entry.client.callTool(entry.tool, args);
    } catch (err) {
      return `Araç hatası: ${err.message}`;
    }
  }

  close() {
    for (const client of this.clients.values()) client.close();
    this.clients.clear();
    this.map.clear();
  }
}

module.exports = { MCPClient, MCPToolbox, MCPError, flattenToolResult, safeName };
