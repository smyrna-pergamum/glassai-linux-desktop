// Serve release/ to a VirtualBox VM over NAT: inside the guest the host is
// http://10.0.2.2:8765/ .  Listens on 127.0.0.1 only.   node scripts/vm/serve-release.js
const http = require("http");
const fs = require("fs");
const path = require("path");

const dir = path.resolve(__dirname, "..", "..", "release");
const port = Number(process.env.PORT || 8765);

http
  .createServer((req, res) => {
    const name = path.basename(decodeURIComponent((req.url || "/").split("?")[0]));
    const file = path.join(dir, name);
    if (!name || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(fs.readdirSync(dir).join("\n") + "\n");
    }
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": fs.statSync(file).size });
    fs.createReadStream(file).pipe(res);
    console.log(`${new Date().toISOString()} GET ${name}`);
    // SERVE_ONCE=1 (mint-live-test.ps1): stop after the first complete download
    if (process.env.SERVE_ONCE === "1") res.on("finish", () => setTimeout(() => process.exit(0), 500));
  })
  .listen(port, "127.0.0.1", () => console.log(`release/ → http://10.0.2.2:${port}/ (in the VM)`));
