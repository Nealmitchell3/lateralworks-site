import { clearedCookie, json } from "./_lib.js";

export async function POST() {
  return json({ ok: true }, 200, { "Set-Cookie": clearedCookie });
}
