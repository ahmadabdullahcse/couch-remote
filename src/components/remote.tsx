"use client";

import {
  FastForward, Laptop, Monitor, Pause, Play, QrCode, Rewind, ShieldAlert, SkipBack, SkipForward,
  Volume1, Volume2, VolumeX, WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

type Status = {
  platform: "mac" | "windows" | "linux" | "unsupported";
  computer: string;
  volume: number | null;
  muted: boolean | null;
  needsPermission: boolean;
};
type Conn = "connecting" | "online" | "offline" | "unpaired";

const TOKEN_KEY = "couch-remote-token";

function haptic() {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(12);
}

export function Remote() {
  const [status, setStatus] = useState<Status | null>(null);
  const [conn, setConn] = useState<Conn>("connecting");
  const [volume, setVolume] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dragging = useRef(false);
  const token = useRef<string | null>(null);
  const lastVolumeSend = useRef(0);

  const api = useCallback(async (path: string, body?: object) => {
    let res: Response;
    try {
      res = await fetch(path, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json", "x-couch-token": token.current ?? "" },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
    } catch {
      return setConn("offline"); // network problem: the computer can't be reached
    }
    if (res.status === 401) return setConn("unpaired");
    const data = await res.json().catch(() => ({ error: "Unexpected answer from the computer" }));
    setConn("online");
    if (!res.ok) return setNotice(data.error ?? "Something went wrong on the computer");
    if (body) setNotice(null);
    setStatus(data);
    if (!dragging.current) setVolume(data.volume);
  }, []);

  // Pick up the pairing token from the QR link (?t=...), keep it, and tidy the URL.
  useEffect(() => {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get("t");
    if (fromUrl) {
      localStorage.setItem(TOKEN_KEY, fromUrl);
      url.searchParams.delete("t");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
    token.current = fromUrl ?? localStorage.getItem(TOKEN_KEY);

    const poll = () => { if (!document.hidden) api("/api/status"); };
    poll();
    const id = setInterval(poll, 3000);
    document.addEventListener("visibilitychange", poll);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", poll); };
  }, [api]);

  const act = (action: string) => () => { haptic(); api("/api/action", { action }); };

  const onSlide = (v: number) => {
    dragging.current = true;
    setVolume(v);
    const now = Date.now();
    if (now - lastVolumeSend.current > 150) {
      lastVolumeSend.current = now;
      api("/api/action", { action: "volume", value: v });
    }
  };
  const onSlideEnd = (v: number) => {
    dragging.current = false;
    api("/api/action", { action: "volume", value: v });
  };

  if (conn === "unpaired") return <NotPaired />;

  const muted = status?.muted ?? false;
  const VolumeIcon = muted || volume === 0 ? VolumeX : (volume ?? 0) < 50 ? Volume1 : Volume2;
  const PlatformIcon = status?.platform === "mac" ? Laptop : Monitor;

  return (
    <main className="no-select mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      {/* Header */}
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-panel">
            <PlatformIcon className="size-5 text-dim" />
          </div>
          <div className="leading-tight">
            <p className="text-xs text-dim">Controlling</p>
            <p className="font-semibold">{status?.computer ?? "your computer"}</p>
          </div>
        </div>
        <ConnectionPill conn={conn} />
      </header>

      {status?.needsPermission && (
        <div className="flex gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <ShieldAlert className="size-5 shrink-0" />
          <p>
            Your Mac needs to allow key presses. Open <b>System Settings → Privacy &amp; Security → Accessibility</b>,
            switch on the app running Couch Remote (e.g. Terminal), then restart it.
          </p>
        </div>
      )}

      {notice && (
        <div role="alert" className="flex gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          <ShieldAlert className="size-5 shrink-0" />
          <p>{notice}</p>
        </div>
      )}

      {/* Play / pause */}
      <button
        onClick={act("playpause")}
        aria-label="Play or pause"
        className="group relative grid h-56 place-items-center overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-accent to-accent-2 shadow-[0_20px_60px_-15px] shadow-accent/50 transition active:scale-[0.97]"
      >
        <div className="absolute inset-0 bg-white/0 transition group-active:bg-white/10" />
        <div className="flex items-center gap-1">
          <Play className="size-20 fill-white stroke-none" />
          <Pause className="size-20 fill-white stroke-none" />
        </div>
      </button>

      {/* Seek */}
      <div className="grid grid-cols-2 gap-3">
        <Pad onClick={act("back")} label="Back"><Rewind className="size-7 fill-current stroke-none" /></Pad>
        <Pad onClick={act("forward")} label="Forward"><FastForward className="size-7 fill-current stroke-none" /></Pad>
      </div>

      {/* Volume */}
      <section className="rounded-3xl bg-panel p-4">
        <div className="mb-1 flex items-center justify-between text-sm">
          <span className="text-dim">Volume</span>
          <span className="font-mono tabular-nums">{muted ? "Muted" : volume ?? "—"}</span>
        </div>
        <input
          type="range" min={0} max={100} step={1}
          value={volume ?? 0}
          disabled={volume === null}
          onChange={(e) => onSlide(Number(e.target.value))}
          onPointerUp={(e) => onSlideEnd(Number((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => onSlideEnd(Number((e.target as HTMLInputElement).value))}
          className="slider"
          style={{ ["--fill" as string]: `${muted ? 0 : volume ?? 0}%` }}
          aria-label="Volume"
        />
        <div className="mt-2 grid grid-cols-3 gap-3">
          <Pad small onClick={act("voldown")} label="Volume down"><span className="text-2xl font-semibold">−</span></Pad>
          <Pad small onClick={act("mute")} label="Mute" active={muted}><VolumeIcon className="size-6" /></Pad>
          <Pad small onClick={act("volup")} label="Volume up"><span className="text-2xl font-semibold">+</span></Pad>
        </div>
      </section>

      {/* Tracks */}
      <div className="grid grid-cols-2 gap-3">
        <Pad small onClick={act("prev")} label="Previous track"><SkipBack className="size-5" /><span className="text-sm text-dim">Previous</span></Pad>
        <Pad small onClick={act("next")} label="Next track"><span className="text-sm text-dim">Next</span><SkipForward className="size-5" /></Pad>
      </div>
    </main>
  );
}

function Pad({ children, onClick, label, small, active }: {
  children: ReactNode; onClick: () => void; label: string; small?: boolean; active?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className={`flex items-center justify-center gap-2 rounded-2xl transition active:scale-95 active:bg-panel-2 ${
        small ? "h-14" : "h-24"
      } ${active ? "bg-rose-500/20 text-rose-300" : small ? "bg-panel-2/60" : "bg-panel"}`}
    >
      {children}
    </button>
  );
}

function ConnectionPill({ conn }: { conn: Conn }) {
  const look = {
    connecting: ["bg-zinc-500", "Connecting"],
    online: ["bg-emerald-400", "Connected"],
    offline: ["bg-rose-500", "Offline"],
    unpaired: ["bg-amber-400", "Not paired"],
  }[conn];
  return (
    <div className="flex items-center gap-2 rounded-full bg-panel px-3 py-1.5 text-xs text-dim">
      {conn === "offline" ? <WifiOff className="size-3.5 text-rose-400" /> : <span className={`size-2 rounded-full ${look[0]}`} />}
      {look[1]}
    </div>
  );
}

function NotPaired() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-5 px-6 text-center">
      <div className="grid size-20 place-items-center rounded-3xl bg-panel">
        <QrCode className="size-10 text-accent" />
      </div>
      <h1 className="text-2xl font-semibold">Scan to pair</h1>
      <p className="text-dim">
        This phone isn&apos;t paired yet. Open <span className="font-mono text-white">localhost:3000/pair</span> on
        the computer running Couch Remote and scan the QR code with your phone&apos;s camera.
      </p>
    </main>
  );
}
