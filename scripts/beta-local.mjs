// Staging helper for the private beta page. Run it beside `npm run dev`:
//   node scripts/beta-local.mjs
// then open http://localhost:3000/beta and sign in with beta / local.
// It answers only this computer, and plays no part in the live site.
import { createReadStream } from "node:fs";
import { open, readdir, readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { buildContent } from "../api/beta/_parse.js";

// Another folder can be given after the command.
const folder =
  process.argv[2] ?? path.join(homedir(), "Dropbox/AI Projects/projectAccelerator_ai/Video");
const names = async () => (await readdir(folder)).filter((n) => /\.(mp4|txt)$/i.test(n));
await names();

let signedIn = false;

createServer(async (req, res) => {
  const origin = req.headers.origin ?? "";
  if (/^http:\/\/localhost:\d+$/.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "content-type");
  }
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    const url = new URL(req.url, "http://localhost");

    if (url.pathname === "/api/beta/login" && req.method === "POST") {
      let text = "";
      for await (const part of req) text += part;
      const { username, password } = JSON.parse(text);
      if (username !== "beta" || password !== "local") {
        return send(401, { error: "That username and password did not work." });
      }
      signedIn = true;
      return send(200, { ok: true });
    }
    if (url.pathname === "/api/beta/logout") {
      signedIn = false;
      return send(200, { ok: true });
    }
    if (!signedIn) return send(401, { error: "Sign in first." });

    if (url.pathname === "/api/beta/content") {
      const files = await Promise.all(
        (await names()).map(async (n) => ({
          pathname: n,
          uploadedAt: (await stat(path.join(folder, n))).mtime,
        }))
      );
      const readHead = async (n) => {
        const file = await open(path.join(folder, n));
        try {
          const { buffer, bytesRead } = await file.read(Buffer.alloc(65536), 0, 65536, 0);
          return buffer.subarray(0, bytesRead);
        } finally {
          await file.close();
        }
      };
      const content = await buildContent(
        files, (n) => readFile(path.join(folder, n), "utf8"), readHead
      );
      return send(200, { company: "Pat Example, Practice Company", ...content });
    }
    if (url.pathname === "/api/beta/video") {
      const name = url.searchParams.get("file") ?? "";
      if (!name.toLowerCase().endsWith(".mp4") || !(await names()).includes(name)) {
        return send(404, { error: "Not found." });
      }
      const file = path.join(folder, name);
      const { size } = await stat(file);
      const asked = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      const start = asked ? Number(asked[1]) : 0;
      const end = asked?.[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
      if (start > end) return res.writeHead(416).end();
      res.writeHead(asked ? 206 : 200, {
        "Content-Type": "video/mp4",
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        ...(asked && { "Content-Range": `bytes ${start}-${end}/${size}` }),
      });
      const stream = createReadStream(file, { start, end });
      stream.on("error", () => res.destroy());
      res.on("close", () => stream.destroy());
      return stream.pipe(res);
    }
    send(404, { error: "Not found." });
  } catch (error) {
    console.error(error.message);
    if (!res.headersSent) send(500, { error: "The local helper hit a problem." });
  }
}).listen(4100, "127.0.0.1", () => {
  console.log("Beta page staging is ready.");
  console.log("Open http://localhost:3000/beta and sign in with username beta, password local");
});
