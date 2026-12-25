// Couch Remote server: runs the Next.js app on your Wi-Fi and prints a QR code to pair your phone.
//   node server.mjs           production (run `npm run build` first)
//   node server.mjs --dev     development with hot reload
//   PORT=4000 node server.mjs --no-open
import { exec, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import next from "next";
import QRCode from "qrcode";

const dev = process.argv.includes("--dev");
const shouldOpen = !process.argv.includes("--no-open");
const port = Number(process.env.PORT || 3000);

// ---- Pairing token: made once, kept in .couch-remote.json so paired phones keep working.
const CONFIG = ".couch-remote.json";
const config = existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, "utf8")) : {};
if (process.argv.includes("--new-token") || !config.token) {
  config.token = randomBytes(12).toString("base64url");
  writeFileSync(CONFIG, JSON.stringify(config, null, 2));
}

// ---- Find this computer's address on the local network (skipping VPN/VM adapters).
function lanAddresses() {
  const skip = /vEthernet|VirtualBox|VMware|docker|utun|bridge|WSL|Hyper-V|tailscale|zerotier|awdl|llw/i;
  const found = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) {
        found.push(a.address);
      }
    }
  }
  return found;
}

// ---- macOS: build the native key-press helper once, so the first tap isn't slow.
if (process.platform === "darwin") {
  const src = "drivers/mac-keys.swift";
  const bin = "drivers/bin/mac-keys";
  if (!existsSync(bin) || statSync(bin).mtimeMs < statSync(src).mtimeMs) {
    console.log("  Building the macOS key helper (first run only)...");
    try {
      mkdirSync("drivers/bin", { recursive: true });
      execFileSync("swiftc", ["-O", src, "-o", bin], { stdio: "inherit" });
    } catch {
      console.log("  ⚠️  Couldn't build it. Play/pause needs Apple's command line tools: run  xcode-select --install");
    }
  }
}

const ips = lanAddresses();
const pairUrl = (ip) => `http://${ip}:${port}/?t=${config.token}`;
process.env.COUCH_TOKEN = config.token;
process.env.COUCH_PAIR_URLS = JSON.stringify(ips.map(pairUrl));

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

const app = next({ dev, port });
const handle = app.getRequestHandler();
await app.prepare();

createServer((req, res) => {
  delete req.headers["x-couch-local"]; // never trust this header from outside
  if (LOOPBACK.has(req.socket.remoteAddress ?? "")) req.headers["x-couch-local"] = "1";
  handle(req, res);
}).listen(port, "0.0.0.0", async () => {
  const local = `http://localhost:${port}/pair`;
  console.log("\n  🛋️  Couch Remote is running\n");
  if (ips.length) {
    console.log(await QRCode.toString(pairUrl(ips[0]), { type: "terminal", small: true }));
    console.log("  Scan with your phone's camera (same Wi-Fi), or open:");
    for (const ip of ips) console.log(`    ${pairUrl(ip)}`);
  } else {
    console.log("  Couldn't find a Wi-Fi/LAN address. Is this computer connected to a network?");
  }
  console.log(`\n  Pairing page on this computer: ${local}`);
  console.log("  Press Ctrl+C to stop.\n");
  if (shouldOpen && !dev) {
    const cmd = process.platform === "win32" ? `start "" "${local}"` : process.platform === "darwin" ? `open "${local}"` : `xdg-open "${local}"`;
    exec(cmd, () => {});
  }
});
