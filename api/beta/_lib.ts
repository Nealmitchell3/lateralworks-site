// Shared code for the private beta page. Files that start with "_" are not
// deployed as routes. This repo is public: no login, company name, version note
// or video may ever be committed here. All of that lives in the private Blob store.
import { get, list, put } from "@vercel/blob";
import {
  createHmac,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { buildContent, parseCompanies, today } from "./_parse.js";

const LOGINS_PATH = "access/logins.json";
const COOKIE = "lw_beta";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const ACCESS_CACHE_MS = 5 * 60_000;

export type Login = {
  id: string;
  name: string;
  issue: string;
  username: string;
  salt: string;
  hash: string;
  sessionKey: string;
  createdAt: string;
};
export type State = {
  logins: Record<string, Login>;
  lastReport?: string;
  lastProblems?: string;
};
// One line of companies.txt. "person" and "email" are empty for a company login.
export type Company = {
  key: string;
  name: string;
  company: string;
  person: string;
  email: string;
  ends: string;
  issue: string;
};
type StoredFile = { pathname: string; uploadedAt: Date };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      ...headers,
    },
  });
}

export function safeEqual(a: string, b: string): boolean {
  const key = randomBytes(32);
  const digest = (s: string) => createHmac("sha256", key).update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

// ── Storage ──

export async function readText(pathname: string): Promise<string | null> {
  const file = await get(pathname, { access: "private", useCache: false });
  if (!file || file.statusCode !== 200) return null;
  return new Response(file.stream).text();
}

export async function listFiles(prefix?: string): Promise<StoredFile[]> {
  const files: StoredFile[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    files.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return files;
}

export async function readState(): Promise<State> {
  const text = await readText(LOGINS_PATH);
  return text ? (JSON.parse(text) as State) : { logins: {} };
}

export async function writeState(state: State): Promise<void> {
  await put(LOGINS_PATH, JSON.stringify(state), {
    access: "private",
    allowOverwrite: true,
    contentType: "application/json",
  });
}

// The newest upload wins, so a corrected list can simply be uploaded again.
export async function readCompanies(): Promise<{ companies: Company[]; problems: string[] }> {
  const newest = (await listFiles())
    .filter((f) => /(^|\/)companies[^/]*\.txt$/i.test(f.pathname))
    .sort((a, b) => +new Date(b.uploadedAt) - +new Date(a.uploadedAt))[0];
  return parseCompanies(newest ? ((await readText(newest.pathname)) ?? "") : "");
}

// ── Logins ──

const hashPassword = (password: string, salt: string) =>
  scryptSync(password, salt, 32).toString("hex");

// No 0/o, 1/l/i: these get read aloud and retyped.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const randomGroup = (length: number) =>
  Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

export function newLogin(company: Company): { password: string; login: Login } {
  const password = [4, 4, 4, 4].map(randomGroup).join("-");
  const salt = randomBytes(16).toString("hex");
  const word =
    (company.person || company.company).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "beta";
  return {
    password,
    login: {
      id: randomBytes(6).toString("hex"),
      name: company.name,
      issue: company.issue,
      username: `${word}-${randomGroup(4)}`,
      salt,
      hash: hashPassword(password, salt),
      sessionKey: randomBytes(32).toString("hex"),
      createdAt: new Date().toISOString(),
    },
  };
}

type Access = { login: Login; company: Company };

// A login works only while its company is on the list, with the same login
// number, and its last day has not passed. The list is the authority.
let cached: { value: Access[]; at: number } | null = null;

async function readAccess(fresh: boolean): Promise<Access[]> {
  if (!fresh && cached && Date.now() - cached.at < ACCESS_CACHE_MS) return cached.value;
  const [state, { companies }] = await Promise.all([readState(), readCompanies()]);
  const value = companies.flatMap((company) => {
    const login = state.logins[company.key];
    return login && login.issue === company.issue ? [{ login, company }] : [];
  });
  cached = { value, at: Date.now() };
  return value;
}

const ended = (company: Company) => today() > company.ends;

export async function checkPassword(
  username: string,
  password: string
): Promise<Access | "ended" | null> {
  const access = await readAccess(true);
  const wanted = username.trim().toLowerCase();
  const found = access.find((a) => a.login.username === wanted);
  // Do the same work for an unknown username, so timing gives nothing away.
  const hash = hashPassword(password.trim().toLowerCase(), found?.login.salt ?? "none");
  if (!found || !safeEqual(hash, found.login.hash)) return null;
  return ended(found.company) ? "ended" : found;
}

// ── Sessions ──
// Each cookie is signed with its own login's key: replacing or removing one
// login signs out whoever uses it and nobody else.

const sign = (value: string, key: string) =>
  createHmac("sha256", key).update(value).digest("hex");

export function sessionCookie(login: Login): string {
  const value = `${login.id}.${Math.floor(Date.now() / 1000) + SESSION_SECONDS}`;
  return `${COOKIE}=${value}.${sign(value, login.sessionKey)}; Path=/api/beta; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`;
}

export const clearedCookie = `${COOKIE}=; Path=/api/beta; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

export async function signedIn(request: Request, fresh = false): Promise<Access | null> {
  const cookies = request.headers.get("cookie") ?? "";
  const match = cookies.match(
    new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{12})\\.(\\d+)\\.([0-9a-f]{64})(?:;|$)`)
  );
  if (!match) return null;
  const [, id, expires, signature] = match;
  if (Number(expires) * 1000 < Date.now()) return null;
  const find = (access: Access[]) =>
    access.find(
      (a) =>
        a.login.id === id &&
        !ended(a.company) &&
        safeEqual(signature, sign(`${id}.${expires}`, a.login.sessionKey))
    ) ?? null;
  // A miss may only mean the logins changed since this copy was cached.
  return find(await readAccess(fresh)) ?? (fresh ? null : find(await readAccess(true)));
}

// ── Activity, for the Monday report ──
// One tiny file each time, named usage/<login id>/<kind>/<time>. A failure here
// must never keep a beta site out.

export async function record(kind: "signin" | "visit", login: Login): Promise<void> {
  const time = new Date().toISOString().replace(/[:.]/g, "-");
  await put(`usage/${login.id}/${kind}/${time}-${randomGroup(4)}`, "1", {
    access: "private",
    contentType: "text/plain",
  }).catch((error) => console.error("Usage was not recorded:", error?.message));
}

async function readHead(pathname: string): Promise<Uint8Array | null> {
  const file = await get(pathname, { access: "private", headers: { Range: "bytes=0-65535" } });
  if (!file || file.statusCode !== 200) return null;
  // If the store ignored the range, do not pull in the whole video.
  if (!file.headers.get("content-range")) {
    await file.stream.cancel();
    return null;
  }
  return new Uint8Array(await new Response(file.stream).arrayBuffer());
}

export async function readContent() {
  return buildContent(await listFiles(), readText, readHead);
}
