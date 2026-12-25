import { connection } from "next/server";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { control } from "@/lib/control";

export async function GET(req: Request) {
  await connection();
  if (!isAuthorized(req)) return unauthorized();
  try {
    return Response.json(await control("status"));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
