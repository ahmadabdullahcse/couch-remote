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

/* ------ Linux (experimental): MPRIS players via playerctl or gdbus, volume via pactl ------ */

const NO_PLAYER =
  "No media player found. Start playing something first. Browsers (YouTube etc.), Spotify and VLC work; mpv needs the mpv-mpris plugin.";

/** Turns playerctl/gdbus/pactl failures into a message the phone can show. */
function linuxError(cmd: string, e: NodeJS.ErrnoException & { stderr?: string }): Error {
  const out = `${e.stderr ?? ""} ${e.message ?? ""}`;
  if (e.code === "ENOENT") {
    const pkg = cmd === "pactl" ? "pulseaudio-utils" : "playerctl";
    return new Error(`"${cmd}" isn't installed on the computer. Install it (e.g. sudo apt install ${pkg}) and restart Couch Remote.`);
  }
  if (/No players found/i.test(out)) return new Error(NO_PLAYER);
  if (/D-Bus|DBus|dbus/.test(out)) {
    return new Error("Couch Remote can't reach the desktop session. Start it from a terminal inside your desktop, not over SSH or with sudo.");
  }
  return new Error(`${cmd} failed: ${out.trim() || "unknown error"}`);
}

const onPath = (cmd: string) =>
  (process.env.PATH ?? "").split(path.delimiter).some((dir) => dir && existsSync(path.join(dir, cmd)));

type MediaCommand = "playpause" | "next" | "prev" | "back" | "forward";
type Player = { id: string; status: string };

/**
 * Talks to media players over MPRIS, the standard Linux media-control interface that browsers,
 * Spotify, VLC etc. implement. Uses playerctl when installed; otherwise gdbus, which ships with
 * practically every desktop (Ubuntu doesn't install playerctl by default).
 */
const mpris = {
  playerctl: {
    async list(): Promise<Player[]> {
      const { stdout } = await run("playerctl", ["--all-players", "status", "--format", "{{playerInstance}}\t{{status}}"])
        .catch((e) => { throw linuxError("playerctl", e); });
      return stdout.trim().split("\n").filter(Boolean).map((line) => {
        const [id, status] = line.split("\t");
        return { id, status };
      });
    },
    async send(id: string, command: MediaCommand) {
      const args = { playpause: ["play-pause"], next: ["next"], prev: ["previous"], back: ["position", "10-"], forward: ["position", "10+"] }[command];
      await run("playerctl", ["--player", id, ...args]).catch((e) => { throw linuxError("playerctl", e); });
    },
  },
  gdbus: {
    call(dest: string, objectPath: string, method: string, ...args: string[]) {
      return run("gdbus", ["call", "--session", "--dest", dest, "--object-path", objectPath, "--method", method, ...args])
        .catch((e) => { throw linuxError("gdbus", e); });
    },
    async list(): Promise<Player[]> {
      const { stdout } = await this.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus.ListNames");
      const ids = [...stdout.matchAll(/'(org\.mpris\.MediaPlayer2\.[^']+)'/g)].map((m) => m[1]);
      return Promise.all(ids.map(async (id) => {
        const res = await this.call(id, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties.Get",
          "org.mpris.MediaPlayer2.Player", "PlaybackStatus").catch(() => null);
        return { id, status: res?.stdout.match(/'(\w+)'/)?.[1] ?? "Unknown" };
      }));
    },
    async send(id: string, command: MediaCommand) {
      const [method, ...args] = {
        playpause: ["PlayPause"], next: ["Next"], prev: ["Previous"],
        back: ["Seek", "int64 -10000000"], forward: ["Seek", "int64 10000000"], // microseconds
      }[command];
      await this.call(id, "/org/mpris/MediaPlayer2", `org.mpris.MediaPlayer2.Player.${method}`, ...args);
    },
  },
};

/**
 * With several media players open (a browser tab, Spotify, ...), plain `playerctl` controls
 * whichever it finds first, often a paused one. Send the command to the one that's playing.
 */
async function mediaCommand(command: MediaCommand) {
  const backend = onPath("playerctl") ? mpris.playerctl : onPath("gdbus") ? mpris.gdbus : null;
  if (!backend) {
    throw new Error("Play/pause needs playerctl on the computer. Install it (e.g. sudo apt install playerctl) and restart Couch Remote.");
  }
  const players = await backend.list();
  const pick =
    players.find((p) => p.status === "Playing") ??
    players.find((p) => p.id.endsWith("playerctld")) ?? // playerctld tracks the most recently active player
    players.find((p) => p.status === "Paused") ??
    players[0];
  if (!pick) throw new Error(NO_PLAYER);
  await backend.send(pick.id, command);
}

async function linux(action: Action, value?: number): Promise<DriverStatus> {
  const sink = "@DEFAULT_SINK@";
  const quiet = (cmd: string, args: string[]) => run(cmd, args).catch(() => undefined);
  const loud = (cmd: string, args: string[]) => run(cmd, args).catch((e) => { throw linuxError(cmd, e); });
  const readVolume = async () => {
    const pct = (await quiet("pactl", ["get-sink-volume", sink]))?.stdout.match(/(\d+)%/);
    return pct ? Number(pct[1]) : null;
  };
  // PulseAudio/PipeWire allow boosting past 100% (distorts), so always set an absolute, capped level.
  const setVolume = async (v: number) => {
    await loud("pactl", ["set-sink-volume", sink, `${Math.max(0, Math.min(100, v))}%`]);
    await loud("pactl", ["set-sink-mute", sink, "0"]);
  };
  switch (action) {
    case "playpause":
    case "next":
    case "prev":
    case "back":
    case "forward": await mediaCommand(action); break;
    case "volup": await setVolume(Math.min(100, (await readVolume()) ?? 0) + 6); break;
    case "voldown": await loud("pactl", ["set-sink-volume", sink, `${Math.max(0, Math.min(100, (await readVolume()) ?? 0) - 6)}%`]); break;
    case "volume": await setVolume(value ?? 0); break;
    case "mute": await loud("pactl", ["set-sink-mute", sink, "toggle"]); break;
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
