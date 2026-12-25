import { timingSafeEqual } from "node:crypto";

/**
 * The custom server (server.mjs) marks requests that come from this computer itself
 * with `x-couch-local: 1`, after removing any copy of that header sent by a client.
 */
export const isLocal = (req: Request) => req.headers.get("x-couch-local") === "1";

/** Phones prove they scanned the QR code by sending the pairing token. */
export function isAuthorized(req: Request) {
  if (isLocal(req)) return true;
  const expected = process.env.COUCH_TOKEN;
  const given = req.headers.get("x-couch-token");
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const unauthorized = () =>
  Response.json({ error: "This phone isn't paired. Scan the QR code shown on your computer." }, { status: 401 });
