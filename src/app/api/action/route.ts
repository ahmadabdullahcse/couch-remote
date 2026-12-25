import { isAuthorized, unauthorized } from "@/lib/auth";
import { ACTIONS, control, type Action } from "@/lib/control";

export async function POST(req: Request) {
  if (!isAuthorized(req)) return unauthorized();
  const body = (await req.json().catch(() => ({}))) as { action?: string; value?: number };
  if (!ACTIONS.includes(body.action as Action)) {
    return Response.json({ error: "Unknown action" }, { status: 400 });
  }
  try {
    return Response.json(await control(body.action as Action, body.value));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
