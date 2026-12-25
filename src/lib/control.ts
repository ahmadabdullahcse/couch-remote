import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const run = promisify(execFile);

export const ACTIONS = [
  "status", "playpause", "next", "prev", "back", "forward", "volup", "voldown", "mute", "volume",
] as const;
export type Action = (typeof ACTIONS)[number];

export type Status = {
  platform: "mac" | "windows" | "linux" | "unsupported";
  computer: string;
  volume: number | null;
  muted: boolean | null;
  /** macOS only: the server isn't allowed to press keys yet (Accessibility). */
  needsPermission: boolean;
};

type DriverStatus = Pick<Status, "volume" | "muted" | "needsPermission">;

const driverPath = (file: string) => path.join(process.cwd(), "drivers", file);

/* -------- macOS: native helper for key presses, JXA for volume -------- */

const MAC_KEYS_SRC = driverPath("mac-keys.swift");
const MAC_KEYS_BIN = driverPath(path.join("bin", "mac-keys"));
const KEY_ACTIONS: Action[] = ["playpause", "next", "prev", "back", "forward"];
let macKeysBuild: Promise<void> | null = null;

/** Compiles drivers/mac-keys.swift once (server.mjs also does this at startup). */
function buildMacKeys() {
  const fresh = existsSync(MAC_KEYS_BIN) && statSync(MAC_KEYS_BIN).mtimeMs >= statSync(MAC_KEYS_SRC).mtimeMs;
  if (fresh) return Promise.resolve();
  mkdirSync(path.dirname(MAC_KEYS_BIN), { recursive: true });
  macKeysBuild ??= run("swiftc", ["-O", MAC_KEYS_SRC, "-o", MAC_KEYS_BIN], { timeout: 120_000 })
    .then(() => undefined)
    .catch(() => {
      macKeysBuild = null;
      throw new Error("Play/pause needs Apple's command line tools. On the Mac, run: xcode-select --install");
    });
  return macKeysBuild;
}

async function mac(action: Action, value?: number): Promise<DriverStatus> {
  if (KEY_ACTIONS.includes(action)) {
    await buildMacKeys();
    // Exit code 3 means "no Accessibility permission yet"; the status below reports that.
    await run(MAC_KEYS_BIN, [action], { timeout: 5000 }).catch((e) => {
      if (e.code !== 3) throw e;
    });
  }
  const args = ["-l", "JavaScript", driverPath("mac.js"), KEY_ACTIONS.includes(action) ? "status" : action];
  if (value !== undefined) args.push(String(value));
  const { stdout } = await run("osascript", args, { timeout: 5000 });
  return JSON.parse(stdout);
}

/* ------------- Windows: one long-lived PowerShell process ------------- */

let ps: ChildProcessWithoutNullStreams | null = null;
let pending: ((line: string) => void)[] = [];
let queue: Promise<unknown> = Promise.resolve();

function powershell() {
  if (ps && ps.exitCode === null) return ps;
  ps = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", driverPath("windows.ps1")],
    { windowsHide: true },
  );
  pending = [];
  createInterface({ input: ps.stdout }).on("line", (line) => pending.shift()?.(line));
  ps.stderr.on("data", (d) => console.error("[windows driver]", String(d).trim()));
  ps.on("exit", () => {
    ps = null;
    pending.splice(0).forEach((resolve) => resolve(JSON.stringify({ error: "driver exited" })));
  });
  return ps;
}

function windows(action: Action, value?: number): Promise<DriverStatus> {
  // Commands go one at a time so answers can't get mixed up.
  const job = queue.then(
    () =>
      new Promise<DriverStatus>((resolve, reject) => {
        const proc = powershell();
        const timer = setTimeout(() => reject(new Error("Windows driver timed out")), 8000);
        pending.push((line) => {
          clearTimeout(timer);
          const data = JSON.parse(line);
          if (data.error) reject(new Error(data.error));
          else resolve(data);
        });
        proc.stdin.write(`${action}${value !== undefined ? ` ${value}` : ""}\n`);
      }),
  );
  queue = job.catch(() => undefined);
  return job;
}

/* -------------- Linux (experimental): playerctl + pactl -------------- */

async function linux(action: Action, value?: number): Promise<DriverStatus> {
  const sink = "@DEFAULT_SINK@";
  const quiet = (cmd: string, args: string[]) => run(cmd, args).catch(() => undefined);
  const readVolume = async () => {
    const pct = (await quiet("pactl", ["get-sink-volume", sink]))?.stdout.match(/(\d+)%/);
    return pct ? Number(pct[1]) : null;
  };
  // PulseAudio/PipeWire allow boosting past 100% (distorts), so always set an absolute, capped level.
  const setVolume = async (v: number) => {
    await quiet("pactl", ["set-sink-volume", sink, `${Math.max(0, Math.min(100, v))}%`]);
    await quiet("pactl", ["set-sink-mute", sink, "0"]);
  };
  switch (action) {
    case "playpause": await quiet("playerctl", ["play-pause"]); break;
    case "next": await quiet("playerctl", ["next"]); break;
    case "prev": await quiet("playerctl", ["previous"]); break;
    case "back": await quiet("playerctl", ["position", "10-"]); break;
    case "forward": await quiet("playerctl", ["position", "10+"]); break;
    case "volup": await setVolume(Math.min(100, (await readVolume()) ?? 0) + 6); break;
    case "voldown": await quiet("pactl", ["set-sink-volume", sink, `${Math.max(0, Math.min(100, (await readVolume()) ?? 0) - 6)}%`]); break;
    case "volume": await setVolume(value ?? 0); break;
    case "mute": await quiet("pactl", ["set-sink-mute", sink, "toggle"]); break;
  }
  const volume = await readVolume();
  const mute = await quiet("pactl", ["get-sink-mute", sink]);
  return {
    volume: volume === null ? null : Math.min(100, volume),
    muted: mute ? /yes/.test(mute.stdout) : null,
    needsPermission: false,
  };
}

/* ------------------------------ entry ------------------------------ */

const platform: Status["platform"] =
  process.platform === "darwin" ? "mac"
  : process.platform === "win32" ? "windows"
  : process.platform === "linux" ? "linux"
  : "unsupported";

export async function control(action: Action, value?: number): Promise<Status> {
  if (action === "volume") value = Math.max(0, Math.min(100, Math.round(value ?? 0)));
  const driver = { mac, windows, linux, unsupported: null }[platform];
  if (!driver) throw new Error(`Couch Remote doesn't support ${process.platform} yet`);
  const result = await driver(action, value);
  return { platform, computer: os.hostname().replace(/\.local$/, ""), ...result };
}
