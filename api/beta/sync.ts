import { del, put } from "@vercel/blob";
import {
  json, listFiles, newLogin, readCompanies, readState, readText, safeEqual, writeState,
  type Company, type State,
} from "./_lib.js";
import { today } from "./_parse.js";

// Runs every morning from the "crons" entry in vercel.json, and on demand from
// the Run button in Vercel (Settings, Cron Jobs). It makes a login for each
// company that is new on the list, and on Mondays sends the usage report.
// A password goes to one place only: the email. It is never logged or returned.
const NOTIFY = process.env.BETA_NOTIFY_EMAIL || "neal.mitchell@lateralworks.com";
const FROM = process.env.BETA_FROM_EMAIL || "lateralworks beta page <onboarding@resend.dev>";
const PAGE = "https://lateralworks.com/beta";
const LOCK = "access/running";
const DAY = 24 * 60 * 60 * 1000;

async function email(subject: string, lines: string[]): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: FROM, to: [NOTIFY], subject, text: lines.join("\n") }),
  });
  if (!response.ok) throw new Error(`Email was refused with status ${response.status}`);
  // Stay under the email service's limit on messages per second.
  await new Promise((resolve) => setTimeout(resolve, 600));
}

const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC", year: "numeric", month: "long", day: "numeric",
  });
const daysUntil = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today())) / DAY);
const times = (n: number) => (n === 1 ? "1 time" : `${n} times`);

async function makeLogins(state: State, companies: Company[], listIsClean: boolean): Promise<number> {
  // A company taken off the list has already lost access; here its login is
  // deleted for good. Skipped while the list is missing, empty or has a line that
  // cannot be read, so a typo never wipes a login that should come back.
  if (listIsClean) {
    for (const key of Object.keys(state.logins)) {
      if (!companies.some((c) => c.key === key)) delete state.logins[key];
    }
  }
  let made = 0;
  for (const company of companies) {
    if (state.logins[company.key]?.issue === company.issue || today() > company.ends) continue;
    const { password, login } = newLogin(company);
    // Saved first, then emailed. If the email fails, the login is taken back out
    // and made again on the next run, so no login exists that nobody received.
    const before = state.logins[company.key];
    state.logins[company.key] = login;
    await writeState(state);
    try {
      // Leave ".ai" off the product name here: mail apps turn it into a link to
      // that domain, and people click it instead of the page address.
      await email(`projectAccelerator Beta Program: login for ${company.name}`, [
        `Here is the login for ${company.name} to the projectAccelerator Beta Program.`,
        "",
        "Sign in here:",
        PAGE,
        "",
        `Username:  ${login.username}`,
        `Password:  ${password}`,
        "",
        `This login works through ${longDate(company.ends)}.`,
        "",
        `It is for ${company.name} only. The page is private, and shows lateralworks development work that is proprietary and confidential. Please do not share the login, or anything you see there, outside your company. We record when each login is used.`,
        "",
        "lateralworks",
      ]);
    } catch (error) {
      if (before) state.logins[company.key] = before;
      else delete state.logins[company.key];
      await writeState(state);
      throw error;
    }
    made++;
  }
  return made;
}

async function report(state: State, companies: Company[]): Promise<void> {
  const usage = (await listFiles("usage/")).map((f) => {
    const [, id, kind] = f.pathname.split("/");
    return { id, kind, at: +new Date(f.uploadedAt) };
  });
  const weekAgo = Date.now() - 7 * DAY;
  const lines = companies.flatMap((company) => {
    const login = state.logins[company.key];
    const mine = usage.filter((u) => u.id === login?.id);
    const recent = (kind: string) => mine.filter((u) => u.kind === kind && u.at > weekAgo).length;
    const last = Math.max(0, ...mine.map((u) => u.at));
    const left = daysUntil(company.ends);
    return [
      company.name,
      `  Past 7 days: signed in ${times(recent("signin"))}, opened the page ${times(recent("visit"))}`,
      last
        ? `  Last used: ${new Date(last).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" })}`
        : "  Last used: never",
      left < 0
        ? `  Access ended ${longDate(company.ends)}`
        : `  Access ends ${longDate(company.ends)}${left <= 14 ? ` (ENDS SOON: ${left === 0 ? "today" : `${left} day${left === 1 ? "" : "s"}`})` : ""}`,
      "",
    ];
  });
  await email("Beta page: who used it this week", [
    ...lines,
    `Page: ${PAGE}`,
    "To change who has access, edit companies.txt and upload it to the private store in Vercel.",
  ]);
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return json({ error: "Not allowed." }, 401);
  }

  // Vercel can deliver the same run twice: only one may work at a time.
  try {
    await put(LOCK, new Date().toISOString(), { access: "private", contentType: "text/plain" });
  } catch (error) {
    const since = await readText(LOCK);
    if (!since) throw error;
    if (Date.now() - Date.parse(since) < 6 * 60_000) {
      return json({ ok: true, skipped: "Another run is still working." });
    }
    await put(LOCK, new Date().toISOString(), {
      access: "private", allowOverwrite: true, contentType: "text/plain",
    });
  }

  try {
    const [state, { companies, problems }] = await Promise.all([readState(), readCompanies()]);
    const made = await makeLogins(state, companies, companies.length > 0 && problems.length === 0);

    const found = problems.join("\n");
    if (found && found !== state.lastProblems) {
      await email("Beta page: a line in companies.txt needs fixing", [
        "These lines could not be read, so they give no access:",
        "",
        ...problems.map((p) => `  ${p}`),
        "",
        "Each line should look like this:  Company name | 2027-03-31",
      ]);
    }
    state.lastProblems = found;

    const isMonday = new Date(`${today()}T12:00:00Z`).getUTCDay() === 1;
    const reported = isMonday && state.lastReport !== today() && companies.length > 0;
    if (reported) {
      await report(state, companies);
      state.lastReport = today();
    }
    await writeState(state);
    return json({ ok: true, companies: companies.length, loginsMade: made, problems: problems.length, reported });
  } finally {
    await del(LOCK).catch(() => null);
  }
}
