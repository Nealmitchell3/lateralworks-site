import { del, put } from "@vercel/blob";
import {
  json, listFiles, newLogin, readCompanies, readState, readText, safeEqual, writeState,
  type Company, type State,
} from "./_lib.js";
import { today } from "./_parse.js";

// Runs every morning from the "crons" entry in vercel.json, and on demand from
// the Run button in Vercel (Settings, Cron Jobs). It makes a login for each
// person or company that is new on the list, and on Mondays sends the usage report.
// A password goes to one place only: the login email. It is never logged,
// returned, or put in the summary or in the copies.
//
// BETA_NOTIFY_EMAIL can hold several addresses with commas between them. All of
// them get the summary, the report and a copy of each person's login email. The
// first is also where replies and company logins go.
const COPIES = (process.env.BETA_NOTIFY_EMAIL || "neal.mitchell@lateralworks.com")
  .split(",").map((a) => a.trim()).filter(Boolean);
const NOTIFY = COPIES[0];
const FROM = process.env.BETA_FROM_EMAIL || "lateralworks beta page <onboarding@resend.dev>";
// Until BETA_FROM_EMAIL holds an address on a domain verified with Resend, mail can
// only go to NOTIFY, so a person's login goes there to be forwarded instead.
const DIRECT = Boolean(process.env.BETA_FROM_EMAIL);
const PAGE = "https://lateralworks.com/beta";
const LOCK = "access/running";
const DAY = 24 * 60 * 60 * 1000;

async function email(subject: string, lines: string[], to = COPIES): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM, to, reply_to: NOTIFY, subject, text: lines.join("\n"),
    }),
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

// Leave ".ai" off the product name in these: mail apps turn it into a link to
// that domain, and people click it instead of the page address.
function loginEmail(entry: Company, username: string, password: string) {
  const login = [
    "Sign in here:",
    PAGE,
    "",
    `Username:  ${username}`,
    `Password:  ${password}`,
    "",
    `Your login works through ${longDate(entry.ends)}.`,
    "",
  ];
  if (!entry.person) {
    return {
      subject: `projectAccelerator Beta Program: login for ${entry.name}`,
      lines: [
        `Here is the login for ${entry.name} to the projectAccelerator Beta Program.`,
        "",
        ...login,
        `It is for ${entry.name} only. The page is private, and shows lateralworks development work that is proprietary and confidential. Please do not share the login, or anything you see there, outside your company. We record when each login is used.`,
        "",
        "lateralworks",
      ],
    };
  }
  return {
    subject: DIRECT
      ? "Your login to the projectAccelerator beta page"
      : `projectAccelerator Beta Program: login for ${entry.name}`,
    lines: [
      `Hi ${entry.person.split(/\s+/)[0]},`,
      "",
      "Neal Mitchell at lateralworks has invited you to see projectAccelerator, the new cloud version of our project planning tools. It is still a prototype, so what you tell us now can change it.",
      "",
      ...login,
      "Start with the highlights video. It runs less than three minutes. The full demo is below it, and you can jump to any chapter.",
      "",
      "Tell us what works, what does not, and what is missing. Reply to this email and it goes to Neal.",
      "",
      `This login is for you alone, and we record when it is used. The page is private and shows work that is proprietary and confidential, so please do not share the login, or anything you see there, outside ${entry.company}. If a colleague should see it, ask Neal for a login for them.`,
      "",
      "lateralworks",
      "",
      "This email was sent automatically by the lateralworks beta page.",
    ],
  };
}

type Made = { sent: Company[]; failed: Company[] };

async function makeLogins(state: State, companies: Company[], listIsClean: boolean): Promise<Made> {
  // Someone taken off the list has already lost access; here the login is
  // deleted for good. Skipped while the list is missing, empty or has a line that
  // cannot be read, so a typo never wipes a login that should come back.
  if (listIsClean) {
    for (const key of Object.keys(state.logins)) {
      if (!companies.some((c) => c.key === key)) delete state.logins[key];
    }
  }
  const made: Made = { sent: [], failed: [] };
  for (const entry of companies) {
    if (state.logins[entry.key]?.issue === entry.issue || today() > entry.ends) continue;
    const { password, login } = newLogin(entry);
    // Saved first, then emailed. If the email is refused, the login is taken back
    // out and made again on the next run, so no login exists that nobody received.
    // One bad address does not hold up the others.
    const before = state.logins[entry.key];
    state.logins[entry.key] = login;
    await writeState(state);
    const { subject, lines } = loginEmail(entry, login.username, password);
    try {
      await email(subject, lines, [DIRECT && entry.email ? entry.email : NOTIFY]);
      made.sent.push(entry);
    } catch (error) {
      console.error("A login email was refused:", (error as Error).message);
      if (before) state.logins[entry.key] = before;
      else delete state.logins[entry.key];
      await writeState(state);
      made.failed.push(entry);
      continue;
    }
    if (!DIRECT || !entry.email) continue;
    // The login itself has been delivered, so a copy that fails must not undo it.
    const copy = loginEmail(entry, login.username, `(only ${entry.person} was sent this)`);
    await email(`Copy: login email to ${entry.name}`, [
      `This was sent to ${entry.person} at ${entry.email}. The password is left out of this copy.`,
      "",
      "----------",
      "",
      ...copy.lines,
    ]).catch((error) => console.error("A copy was refused:", (error as Error).message));
  }
  return made;
}

// Says who was sent a login. No passwords.
async function summary({ sent, failed }: Made): Promise<void> {
  const direct = sent.filter((e) => DIRECT && e.email);
  if (!direct.length && !failed.length) return;
  const row = (e: Company) => `  ${e.name}${e.email ? `, ${e.email}` : ""}, through ${longDate(e.ends)}`;
  await email(
    failed.length ? "Beta page: some login emails were not sent" : "Beta page: login emails sent",
    [
      ...(direct.length ? ["A login was sent to:", "", ...direct.map(row), ""] : []),
      ...(failed.length
        ? ["These were refused. Check the address in companies.txt. They will be tried again tomorrow morning, or when you press Run:", "", ...failed.map(row), ""]
        : []),
      `Their replies go to ${NOTIFY}.`,
    ]
  );
}

async function report(state: State, companies: Company[]): Promise<void> {
  const usage = (await listFiles("usage/")).map((f) => {
    const [, id, kind] = f.pathname.split("/");
    return { id, kind, at: +new Date(f.uploadedAt) };
  });
  const weekAgo = Date.now() - 7 * DAY;
  const groups = new Map<string, Company[]>();
  for (const entry of companies) groups.set(entry.company, [...(groups.get(entry.company) ?? []), entry]);
  const lines = Array.from(groups).flatMap(([company, entries]) => [
    company,
    ...entries.flatMap((entry) => {
      const mine = usage.filter((u) => u.id === state.logins[entry.key]?.id);
      const recent = (kind: string) => mine.filter((u) => u.kind === kind && u.at > weekAgo).length;
      const last = Math.max(0, ...mine.map((u) => u.at));
      const left = daysUntil(entry.ends);
      const lastUsed = last
        ? new Date(last).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" })
        : "never";
      return [
        `  ${entry.person || "Company login"}`,
        `    Past 7 days: signed in ${times(recent("signin"))}, opened the page ${times(recent("visit"))}`,
        `    Last used: ${lastUsed}`,
        left < 0
          ? `    Access ended ${longDate(entry.ends)}`
          : `    Access ends ${longDate(entry.ends)}${left <= 14 ? ` (ENDS SOON: ${left === 0 ? "today" : `${left} day${left === 1 ? "" : "s"}`})` : ""}`,
      ];
    }),
    "",
  ]);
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

    await summary(made);

    const found = problems.join("\n");
    if (found && found !== state.lastProblems) {
      await email("Beta page: a line in companies.txt needs fixing", [
        "These lines could not be read, so they give no access:",
        "",
        ...problems.map((p) => `  ${p}`),
        "",
        "Each line should look like this:",
        "  Company | Person | email address | 2027-03-31",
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
    return json({ ok: true, companies: companies.length, loginsMade: made.sent.length, refused: made.failed.length, problems: problems.length, reported });
  } finally {
    await del(LOCK).catch(() => null);
  }
}
