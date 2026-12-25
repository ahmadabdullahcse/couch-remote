// Smoke test: starts the real server (run `npm run build` first) and checks every endpoint.
// Works on macOS, Windows and Linux. Never presses media keys.
//   node tests/smoke.mjs
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";

const PORT = Number(process.env.PORT || 3099);
const local = `http://127.0.0.1:${PORT}`;
const expectedPlatform = { darwin: "mac", win32: "windows", linux: "linux" }[process.platform];

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const server = spawn(process.execPath, ["server.mjs", "--no-open"], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));

async function waitForServer() {
  for (let i = 0; i < 240; i++) {
    try {
      await fetch(`${local}/pair`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("server did not start within 2 minutes");
}

const getJson = async (url, init) => {
  const res = await fetch(url, init);
  return { status: res.status, body: await res.json().catch(() => null) };
};
const post = (base, body, headers = {}) =>
  getJson(`${base}/api/action`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

try {
  await waitForServer();
  console.log("== pages");
  for (const path of ["/", "/pair", "/manifest.webmanifest", "/icon.svg"]) {
    const res = await fetch(local + path);
    check(`GET ${path}`, res.status === 200, String(res.status));
  }

  console.log("== status (from this computer)");
  const status = await getJson(`${local}/api/status`);
  check("status answers", status.status === 200, JSON.stringify(status.body));
  check("platform detected", status.body?.platform === expectedPlatform, status.body?.platform);
  check("status has volume/muted fields", status.body && "volume" in status.body && "muted" in status.body);

  console.log("== actions");
  const bad = await post(local, { action: "rm -rf" });
  check("unknown action rejected", bad.status === 400, String(bad.status));
  const empty = await getJson(`${local}/api/action`, { method: "POST", body: "not json" });
  check("malformed body rejected", empty.status === 400, String(empty.status));

  console.log("== pairing page (from this computer)");
  const pair = await getJson(`${local}/api/pair`);
  check("pair info available locally", pair.status === 200 && Array.isArray(pair.body?.urls), String(pair.status));

  // Requests from another device: reach the server through a non-loopback address of this machine.
  const lanIp = Object.values(networkInterfaces()).flat().find((a) => a && a.family === "IPv4" && !a.internal)?.address;
  if (lanIp) {
    console.log(`== security (as another device, via ${lanIp})`);
    const remote = `http://${lanIp}:${PORT}`;
    const token = JSON.parse(readFileSync(".couch-remote.json", "utf8")).token;
    check("no token → 401", (await getJson(`${remote}/api/status`)).status === 401);
    check("wrong token → 401", (await getJson(`${remote}/api/status`, { headers: { "x-couch-token": "nope" } })).status === 401);
    check(
      "spoofed local header → 401",
      (await getJson(`${remote}/api/status`, { headers: { "x-couch-local": "1" } })).status === 401,
    );
    check("action without token → 401", (await post(remote, { action: "playpause" })).status === 401);
    check("pair info hidden from other devices → 403", (await getJson(`${remote}/api/pair`)).status === 403);
    const withToken = await getJson(`${remote}/api/status`, { headers: { "x-couch-token": token } });
    check("right token → same answer as locally", withToken.status === status.status, String(withToken.status));
  } else {
    console.log("== security: skipped (no network address on this machine)");
  }
} catch (e) {
  check("smoke test ran", false, e.message);
} finally {
  server.kill();
}

if (failures) {
  console.log(`\n${failures} check(s) failed. Server output:\n${log}`);
  process.exit(1);
}
console.log("\nAll smoke checks passed.");
process.exit(0);
