// Builds the beta page from file names. Used by the live functions and by
// scripts/beta-local.mjs, so localhost and the live page follow the same rules.
//   anything_rev2.0.mp4             the full demo. Only the highest version is shown
//   anything_highlights_rev1.0.mp4  the highlights video, shown first. Same rule
//   the same name ending in .txt    optional notes; lines like "0:40 Title" become chapters
//   feedback-link.txt     optional; the feedback link
//   about.txt             optional; the product summary. Lines with "|" make a table
//   companies.txt         who has access; see parseCompanies below

/** @param {string} pathname */
export function versionOf(pathname) {
  const name = pathname.split("/").pop() ?? "";
  const match = name.match(/(?:^|[^a-z])(?:revision|rev|version|ver|v)[ _.-]?(\d+(?:\.\d+)*)/i);
  return match ? match[1] : null;
}

// "highlight" anywhere in the file name makes it the highlights video.
const KINDS = [
  { kind: "highlights", title: "Highlights" },
  { kind: "demo", title: "Full demo" },
];
/** @param {string} pathname */
const kindOf = (pathname) =>
  /highlight/i.test(pathname.split("/").pop() ?? "") ? "highlights" : "demo";

/**
 * The running time in seconds, read from the start of an .mp4 file. Null if it
 * is not there; the page then asks the browser instead.
 * @param {Uint8Array | null} head
 */
export function secondsOf(head) {
  if (!head) return null;
  const at = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  const i = at.indexOf("mvhd");
  if (i < 0 || i + 36 > at.length) return null;
  const long = at[i + 4] === 1;
  const scale = at.readUInt32BE(i + (long ? 24 : 16));
  const length = long ? Number(at.readBigUInt64BE(i + 28)) : at.readUInt32BE(i + 20);
  return scale && length ? length / scale : null;
}

/** @param {string} a @param {string} b */
function compareVersions(a, b) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** @param {string} text */
const linesOf = (text) =>
  text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** @param {string} text */
function parseNotes(text) {
  /** @type {string[]} */
  const notes = [];
  /** @type {{ seconds: number, title: string }[]} */
  const chapters = [];
  for (const line of linesOf(text)) {
    const m = line.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})\s+(.+)$/);
    if (m) {
      chapters.push({
        seconds: Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]),
        title: m[4],
      });
    } else {
      notes.push(line);
    }
  }
  return { notes, chapters };
}

/** @param {string} text */
function parseAbout(text) {
  const lines = linesOf(text);
  return {
    paragraphs: lines.filter((l) => !l.includes("|")),
    table: lines.filter((l) => l.includes("|")).map((l) => l.split("|").map((c) => c.trim())),
  };
}

/**
 * @param {{ pathname: string, uploadedAt: Date }[]} list
 * @param {(pathname: string) => Promise<string | null>} readText
 * @param {(pathname: string) => Promise<Uint8Array | null>} readHead first bytes of a file
 */
export async function buildContent(list, readText, readHead) {
  // Newest upload wins when the same version was uploaded twice.
  const files = [...list].sort((a, b) => +new Date(b.uploadedAt) - +new Date(a.uploadedAt));

  /** @param {RegExp} name */
  const readNewest = async (name) => {
    const file = files.find((f) => name.test(f.pathname));
    return file ? ((await readText(file.pathname)) ?? "").trim() : "";
  };

  /** @param {string} kind @param {string} extension @param {string} [version] */
  const pick = (kind, extension, version) =>
    files
      .filter(({ pathname }) => {
        const v = versionOf(pathname);
        return (
          v && pathname.toLowerCase().endsWith(extension) && kindOf(pathname) === kind &&
          (!version || v === version)
        );
      })
      // The sort keeps the newest upload first among files of the same version.
      .sort((a, b) => compareVersions(versionOf(b.pathname) ?? "", versionOf(a.pathname) ?? ""))[0];

  const videos = (
    await Promise.all(
      KINDS.map(async ({ kind, title }) => {
        const file = pick(kind, ".mp4");
        if (!file) return [];
        const version = versionOf(file.pathname) ?? "";
        const textFile = pick(kind, ".txt", version);
        const [text, head] = await Promise.all([
          textFile ? readText(textFile.pathname) : null,
          readHead(file.pathname).catch(() => null),
        ]);
        const uploadedAt = new Date(file.uploadedAt).toISOString();
        const query = new URLSearchParams({ file: file.pathname, t: uploadedAt });
        return [{
          kind, title, version, uploadedAt,
          seconds: secondsOf(head),
          src: `/api/beta/video?${query}`,
          ...parseNotes(text ?? ""),
        }];
      })
    )
  ).flat();

  const link = await readNewest(/(^|\/)feedback-link[^/]*\.txt$/i);
  const about = await readNewest(/(^|\/)about[^/]*\.txt$/i);
  return {
    videos,
    feedbackUrl: /^https:\/\/\S+$/.test(link) ? link : null,
    about: about ? parseAbout(about) : null,
  };
}

// ── Companies ──

/** "2027-03-31" or "3/31/2027" to "2027-03-31"; null if it is not a real date. @param {string} text */
function isoDate(text) {
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : us ? [us[3], us[1], us[2]] : ["", "", ""];
  if (!y) return null;
  const out = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const date = new Date(`${out}T00:00:00Z`);
  return !isNaN(+date) && date.toISOString().slice(0, 10) === out ? out : null;
}

/** @param {string} name */
const keyOf = (name) => name.toLowerCase().replace(/\s+/g, " ").trim();

const EMAIL = /^[^\s@|<>,;]+@[^\s@|<>,;]+\.[^\s@|<>,;]+$/;

/**
 * One line for each login:
 *   Company | Person | email | last day        a login for one person, emailed to them
 *   Company | last day                         one login for a whole company
 * A number at the end ("| 2") replaces that login when it changes. Lines that
 * start with # are ignored. A line that cannot be read gives no access and is
 * reported.
 * @param {string} text
 */
export function parseCompanies(text) {
  /** @type {{ key: string, name: string, company: string, person: string, email: string, ends: string, issue: string }[]} */
  const companies = [];
  /** @type {string[]} */
  const problems = [];
  for (const line of linesOf(text)) {
    if (line.startsWith("#")) continue;
    const cells = line.split("|").map((c) => c.trim());
    // Four or more parts, or an @ anywhere, means a line for one person.
    const personal = cells.length > 3 || line.includes("@");
    const [company = "", person = "", email = "", last = "", issue = "", ...rest] = personal
      ? cells
      : [cells[0], "", "", cells[1], cells[2]];
    const ends = isoDate(last);
    const key = personal ? email.toLowerCase() : keyOf(company);
    if (!company || !ends || rest.length || (personal && (!person || !EMAIL.test(email)))) {
      problems.push(line);
    } else if (companies.some((c) => c.key === key)) {
      problems.push(`${line} (listed twice)`);
    } else {
      const name = personal ? `${person}, ${company}` : company;
      companies.push({ key, name, company, person, email, ends, issue: issue || "1" });
    }
  }
  return { companies, problems };
}

/** Today in California, as "2027-03-31". The last day of access is included. */
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
