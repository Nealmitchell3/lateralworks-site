import { get } from "@vercel/blob";
import { json, signedIn } from "./_lib.js";
import { versionOf } from "./_parse.js";

// Every piece of the video is checked against the session. Pieces are small so
// no request runs long, whatever the length of the video.
const PIECE = 4 * 1024 * 1024;

export async function GET(request: Request) {
  if (!(await signedIn(request))) return json({ error: "Sign in first." }, 401);

  const file = new URL(request.url).searchParams.get("file") ?? "";
  if (!file.toLowerCase().endsWith(".mp4") || !versionOf(file)) {
    return json({ error: "Not found." }, 404);
  }

  const asked = request.headers.get("range")?.match(/^bytes=(\d+)-(\d*)$/);
  const start = asked ? Number(asked[1]) : 0;
  const last = asked?.[2] ? Number(asked[2]) : Infinity;
  if (last < start) return new Response(null, { status: 416 });
  const end = Math.min(last, start + PIECE - 1);

  const piece = await get(file, {
    access: "private",
    headers: { Range: `bytes=${start}-${end}` },
  });
  if (!piece || piece.statusCode !== 200) return json({ error: "Not found." }, 404);

  const contentRange = piece.headers.get("content-range");
  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const length = piece.headers.get("content-length");
  if (length) headers["Content-Length"] = length;
  // The store may ignore the range and send the whole file: pass that on as a 200.
  if (contentRange) headers["Content-Range"] = contentRange;
  return new Response(piece.stream, { status: contentRange ? 206 : 200, headers });
}
