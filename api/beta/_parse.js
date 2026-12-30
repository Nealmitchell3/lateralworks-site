// Builds the beta page from file names. Used by the live functions and by
// scripts/beta-local.mjs, so localhost and the live page follow the same rules.
//   anything_rev1.1.mp4   the video for version 1.1
//   anything_rev1.1.txt   optional notes; lines like "0:40 Title" become chapters
//   feedback-link.txt     optional; the feedback link
//   about.txt             optional; the product summary. Lines with "|" make a table
//   companies.txt         who has access: "Company name | last day of access"

/** @param {string} pathname */
export function versionOf(pathname) {
  const name = pathname.split("/").pop() ?? "";
  const match = name.match(/(?:^|[^a-z])(?:revision|rev|version|ver|v)[ _.-]?(\d+(?:\.\d+)*)/i);
  return match ? match[1] : null;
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
 */
export async function buildContent(list, readText) {
  // Newest upload wins when the same version was uploaded twice.
  const files = [...list].sort((a, b) => +new Date(b.uploadedAt) - +new Date(a.uploadedAt));

  /** @param {string} extension */
  const newest = (extension) => {
    const found = new Map();
    for (const f of files) {
      if (!f.pathname.toLowerCase().endsWith(extension)) continue;
      const v = versionOf(f.pathname);
      if (v && !found.has(v)) found.set(v, f);
    }
    return found;
  };
  /** @param {RegExp} name */
  const readNewest = async (name) => {
    const file = files.find((f) => name.test(f.pathname));
    return file ? ((await readText(file.pathname)) ?? "").trim() : "";
  };

  const texts = newest(".txt");
  const versions = await Promise.all(
    Array.from(newest(".mp4"), async ([version, file]) => {
      const textFile = texts.get(version);
      const text = textFile ? await readText(textFile.pathname) : null;
      const uploadedAt = new Date(file.uploadedAt).toISOString();
      const query = new URLSearchParams({ file: file.pathname, t: uploadedAt });
      return { version, uploadedAt, src: `/api/beta/video?${query}`, ...parseNotes(text ?? "") };
    })
  );
  versions.sort((a, b) => compareVersions(b.version, a.version));

  const link = await readNewest(/(^|\/)feedback-link[^/]*\.txt$/i);
  const about = await readNewest(/(^|\/)about[^/]*\.txt$/i);
  return {
    versions,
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

/**
 * Lines: "Company | last day" or "Company | last day | 2". Changing the number
 * at the end replaces that company's login. Lines starting with # are ignored.
 * A line that cannot be read gives no access and is reported.
 * @param {string} text
 */
export function parseCompanies(text) {
  /** @type {{ key: string, name: string, ends: string, issue: string }[]} */
  const companies = [];
  /** @type {string[]} */
  const problems = [];
  for (const line of linesOf(text)) {
    if (line.startsWith("#")) continue;
    const [name = "", last = "", issue = "", ...rest] = line.split("|").map((c) => c.trim());
    const ends = isoDate(last);
    const key = keyOf(name);
    if (!key || !ends || rest.length) problems.push(line);
    else if (companies.some((c) => c.key === key)) problems.push(`${line} (listed twice)`);
    else companies.push({ key, name, ends, issue: issue || "1" });
  }
  return { companies, problems };
}

/** Today in California, as "2027-03-31". The last day of access is included. */
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
