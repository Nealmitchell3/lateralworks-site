import { json, readContent, record, signedIn } from "./_lib.js";

export async function GET(request: Request) {
  const access = await signedIn(request, true);
  if (!access) return json({ error: "Sign in first." }, 401);
  const [content] = await Promise.all([readContent(), record("visit", access.login)]);
  return json({ company: access.company.name, ...content });
}
