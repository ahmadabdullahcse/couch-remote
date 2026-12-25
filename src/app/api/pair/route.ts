import { connection } from "next/server";
import QRCode from "qrcode";
import { isLocal } from "@/lib/auth";

// Only the computer itself may see the pairing link (it contains the token).
export async function GET(req: Request) {
  await connection();
  if (!isLocal(req)) return Response.json({ error: "Open this page on the computer running Couch Remote." }, { status: 403 });
  const urls: string[] = JSON.parse(process.env.COUCH_PAIR_URLS || "[]");
  const qr = urls[0]
    ? await QRCode.toString(urls[0], { type: "svg", margin: 1, color: { dark: "#0b0b10", light: "#ffffff" } })
    : null;
  return Response.json({ urls, qr });
}
