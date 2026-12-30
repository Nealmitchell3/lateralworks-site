import { checkPassword, json, record, sessionCookie } from "./_lib.js";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const username = body?.username;
  const password = body?.password;
  if (
    typeof username !== "string" || typeof password !== "string" ||
    username.length > 100 || password.length > 100
  ) {
    return json({ error: "Enter the username and password." }, 400);
  }
  const result = await checkPassword(username, password);
  if (!result) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return json({ error: "That username and password did not work." }, 401);
  }
  if (result === "ended") {
    return json({ error: "Access for this login has ended. Ask your lateralworks contact." }, 403);
  }
  await record("signin", result.login);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(result.login) });
}
