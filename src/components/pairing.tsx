"use client";

import { Check, Copy, Smartphone, Wifi } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

type Pair = { urls: string[]; qr: string | null };

export function Pairing() {
  const [pair, setPair] = useState<Pair | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/pair", { cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        setPair(data);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const copy = async (url: string) => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col justify-center gap-10 px-6 py-12 md:flex-row md:items-center">
      <section className="flex-1 space-y-6">
        <div className="flex items-center gap-3">
          <div className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-accent to-accent-2 text-xl">🛋️</div>
          <h1 className="text-3xl font-semibold tracking-tight">Couch Remote</h1>
        </div>
        <p className="text-lg text-dim">Pair your phone and control playback on this computer from anywhere in the room.</p>
        <ol className="space-y-4">
          <Step icon={<Wifi className="size-5" />} title="Same Wi-Fi">Connect your phone to the same network as this computer.</Step>
          <Step icon={<Smartphone className="size-5" />} title="Scan the code">Point your phone&apos;s camera at the QR code and open the link.</Step>
          <Step icon={<span className="text-sm font-bold">+</span>} title="Add to Home Screen">
            iPhone: Share → Add to Home Screen. Android: ⋮ → Add to Home screen. It opens like an app.
          </Step>
        </ol>
        <Link href="/" className="inline-block text-sm text-accent hover:underline">Try the remote on this computer →</Link>
      </section>

      <section className="flex flex-col items-center gap-4">
        <div className="grid size-72 place-items-center rounded-3xl bg-white p-4 shadow-[0_30px_80px_-20px] shadow-accent/40">
          {pair?.qr ? (
            <div className="size-full [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: pair.qr }} />
          ) : (
            <p className="px-6 text-center text-sm text-zinc-500">
              {error ?? (pair ? "No network address found. Is this computer on Wi-Fi?" : "Loading…")}
            </p>
          )}
        </div>
        {pair?.urls.map((url) => (
          <button
            key={url}
            onClick={() => copy(url)}
            className="flex max-w-72 items-center gap-2 rounded-xl bg-panel px-3 py-2 font-mono text-xs text-dim hover:text-white"
            title="Copy link"
          >
            <span className="truncate">{url.replace(/\?t=.*/, "")}</span>
            {copied ? <Check className="size-4 shrink-0 text-emerald-400" /> : <Copy className="size-4 shrink-0" />}
          </button>
        ))}
        <p className="max-w-72 text-center text-xs text-dim">
          The code contains a private pairing key. Only devices that scan it can control this computer.
        </p>
      </section>
    </main>
  );
}

function Step({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-panel text-accent">{icon}</div>
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-sm text-dim">{children}</p>
      </div>
    </li>
  );
}
