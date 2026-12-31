"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Chapter = { seconds: number; title: string };
type Video = {
  kind: string;
  title: string;
  version: string;
  uploadedAt: string;
  seconds: number | null;
  src: string;
  notes: string[];
  chapters: Chapter[];
};
type About = { paragraphs: string[]; table: string[][] };
type Content = { company: string; videos: Video[]; feedbackUrl: string | null; about: About | null };
type View = "loading" | "signed-out" | "signed-in" | "error";

// On localhost the sign-in and video come from scripts/beta-local.mjs.
const API = process.env.NODE_ENV === "development" ? "http://127.0.0.1:4100" : "";

const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

export default function BetaPortal() {
  const [view, setView] = useState<View>("loading");
  const [content, setContent] = useState<Content | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/beta/content`, { cache: "no-store" });
      if (res.ok) {
        setContent(await res.json());
        setView("signed-in");
      } else if (res.status === 401) {
        setContent(null);
        setView("signed-out");
      } else {
        setView("error");
      }
    } catch {
      setView("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`${API}/api/beta/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: form.get("username"), password: form.get("password") }),
      });
      if (res.ok) await load();
      else {
        const body = await res.json().catch(() => null);
        setMessage(body?.error ?? "Sign-in is not available right now. Try again in a minute.");
      }
    } catch {
      setMessage("Could not reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }

  async function signOut() {
    await fetch(`${API}/api/beta/logout`, { method: "POST" }).catch(() => null);
    setContent(null);
    setView("signed-out");
  }

  const wrap = "max-w-8xl mx-auto px-6 lg:px-10";

  if (view === "loading") {
    return (
      <section className="bg-cream py-20 min-h-[24rem]">
        <p className={`${wrap} text-sm text-ink-secondary`} role="status">Loading</p>
      </section>
    );
  }

  if (view === "error") {
    return (
      <section className="bg-cream py-20 min-h-[24rem]">
        <div className={wrap}>
          <p className="text-sm text-ink-secondary mb-5" role="alert">
            {API ? "The local helper is not running. Start scripts/beta-local.mjs in a second terminal." : "This page could not load."}
          </p>
          <button onClick={load} className="text-[12px] font-semibold tracking-wider uppercase px-8 py-4 bg-navy text-white hover:bg-navy-light transition-colors">
            Try again
          </button>
        </div>
      </section>
    );
  }

  if (view === "signed-out" || !content) {
    const input =
      "w-full bg-cream border border-border px-4 py-3 text-base text-navy focus:outline-none focus:ring-2 focus:ring-gold focus:border-transparent transition-all";
    const label = "block text-sm font-medium text-navy mb-2";
    return (
      <section className="bg-cream py-16 lg:py-20">
        <div className={wrap}>
          <div className="max-w-md bg-cream-dark p-8 lg:p-10">
            <h2 className="font-semibold tracking-tight text-navy text-2xl mb-6">Sign in</h2>
            <form onSubmit={signIn} className="space-y-5">
              <div>
                <label htmlFor="beta-username" className={label}>Username</label>
                <input id="beta-username" name="username" type="text" required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={input} />
              </div>
              <div>
                <label htmlFor="beta-password" className={label}>Password</label>
                <input id="beta-password" name="password" type="password" required autoComplete="current-password" className={input} />
              </div>
              {message && <p role="alert" className="text-sm font-medium text-red-800">{message}</p>}
              <button type="submit" disabled={busy} className="w-full text-[12px] font-semibold tracking-wider uppercase px-8 py-4 bg-navy text-white hover:bg-navy-light transition-colors disabled:opacity-60">
                {busy ? "Signing in" : "Sign in"}
              </button>
            </form>
            <p className="text-[13px] text-ink-secondary leading-relaxed mt-6">
              Your login is for you alone. Please do not share it. We record when each login is used.
              If yours has stopped working, or a colleague needs one, ask your lateralworks contact.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const { company, videos, feedbackUrl, about } = content;

  const feedback = (
    <div className="bg-cream-dark p-6">
      <h3 className="font-semibold text-navy text-base mb-2">Your feedback</h3>
      {feedbackUrl ? (
        <>
          <p className="text-sm text-ink-secondary leading-relaxed mb-4">Tell us what works, what does not, and what is missing.</p>
          <a href={feedbackUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-[12px] font-semibold tracking-wider uppercase px-6 py-3 bg-navy text-white hover:bg-navy-light transition-colors">
            Give feedback
          </a>
        </>
      ) : (
        <p className="text-sm text-ink-secondary leading-relaxed">The feedback link will be posted here.</p>
      )}
    </div>
  );

  return (
    <section className="bg-cream py-12 lg:py-16">
      <div className={wrap}>
        <div className="flex flex-wrap items-baseline justify-between gap-4 mb-8">
          <p className="text-sm font-medium text-navy border-l-4 border-gold pl-3">
            Access provided to {company}
          </p>
          <button onClick={signOut} className="text-sm text-ink-secondary underline hover:text-navy">Sign out</button>
        </div>

        {videos.length === 0 && <p className="text-sm text-ink-secondary">No demo has been posted yet.</p>}

        {videos.map((v, i) => (
          <VideoSection
            key={v.src}
            video={v}
            next={videos[i + 1]}
            company={company}
            recheck={load}
            className={i > 0 ? "mt-14 lg:mt-16 pt-10 border-t border-border" : ""}
          >
            {i === videos.length - 1 && feedback}
          </VideoSection>
        ))}

        {about && (
          <div className="mt-14 lg:mt-16 pt-10 border-t border-border">
            <h2 className="font-semibold tracking-tight text-navy text-2xl lg:text-3xl mb-6">What is projectAccelerator.ai?</h2>
            <div className="space-y-4 max-w-3xl">
              {about.paragraphs.map((p, i) => (
                <p key={i} className="text-base font-light text-ink leading-relaxed">{p}</p>
              ))}
            </div>
            {about.table.length > 1 && (
              <div className="mt-8 max-w-5xl overflow-x-auto">
                <table className="w-full text-left text-[13px] sm:text-sm text-ink border-t-2 border-navy">
                  <thead>
                    <tr className="border-b border-border">
                      {about.table[0].map((c, i) => (
                        <th key={i} scope="col" className="py-3 pr-3 sm:pr-6 font-semibold text-navy align-bottom">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {about.table.slice(1).map((row, r) => (
                      <tr key={r} className="border-b border-border">
                        {row.map((c, i) =>
                          i === 0 ? (
                            <th key={i} scope="row" className="py-3 pr-3 sm:pr-6 font-semibold text-navy align-top w-1/5">{c}</th>
                          ) : (
                            <td key={i} className="py-3 pr-3 sm:pr-6 leading-relaxed align-top w-2/5">{c}</td>
                          )
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function VideoSection({
  video, next, company, recheck, className, children,
}: {
  video: Video;
  next?: Video;
  company: string;
  recheck: () => Promise<void>;
  className: string;
  children: React.ReactNode;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const [seconds, setSeconds] = useState(video.seconds);
  const [failed, setFailed] = useState(false);
  const name = `${video.title}, version ${video.version}`;
  const { notes, chapters } = video;

  // The login may have changed while the page was open: check before blaming the video.
  async function onError() {
    setFailed(true);
    await recheck();
  }

  // One video at a time.
  function onPlay() {
    document.querySelectorAll("video").forEach((v) => {
      if (v !== player.current) v.pause();
    });
  }

  function jump(to: number) {
    if (!player.current) return;
    player.current.currentTime = to;
    player.current.play().catch(() => null);
    player.current.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const description = notes.length > 0 && (
    <div className="space-y-3 max-w-2xl">
      {notes.map((n, i) => (
        <p key={i} className="text-base font-light text-ink leading-relaxed">{n}</p>
      ))}
    </div>
  );

  return (
    <div id={video.kind} className={`scroll-mt-24 ${className}`}>
      <h2 className="font-semibold tracking-tight text-navy text-2xl lg:text-3xl mb-2">{video.title}</h2>
      <p className="text-sm text-ink-secondary mb-6">
        {seconds ? (
          <>
            <span className="font-semibold text-navy">Run time: {clock(Math.floor(seconds))} minutes</span>
            <span aria-hidden="true" className="mx-2">|</span>
          </>
        ) : null}
        Version {video.version}
      </p>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
        <div className="lg:col-span-2 min-w-0">
          <video
            ref={player}
            src={`${API}${video.src}`}
            controls
            playsInline
            preload="metadata"
            controlsList="nodownload"
            onError={onError}
            onPlay={onPlay}
            onLoadedMetadata={(e) => {
              setFailed(false);
              if (!seconds && isFinite(e.currentTarget.duration)) setSeconds(e.currentTarget.duration);
            }}
            aria-label={name}
            className="w-full aspect-video bg-navy"
          />
          <div className="flex flex-wrap justify-between gap-2 mt-3 text-[13px] text-ink-secondary">
            <span>Posted {day(video.uploadedAt)}</span>
            <span>Provided to {company}. Proprietary and Confidential. © lateralworks</span>
          </div>
          {failed && (
            <p role="alert" className="mt-4 text-sm font-medium text-red-800">
              The video could not play. Reload the page and try again.
            </p>
          )}
          {chapters.length > 0 && description && <div className="mt-6">{description}</div>}
        </div>

        <div className="space-y-10">
          {chapters.length > 0 ? (
            <div>
              <h3 className="font-semibold text-navy text-base mb-3">In this video</h3>
              <ol className="border-t border-border lg:max-h-[27rem] lg:overflow-y-auto">
                {chapters.map((c) => (
                  <li key={c.seconds} className="border-b border-border">
                    <button onClick={() => jump(c.seconds)} className="w-full flex gap-4 py-2.5 text-left text-sm text-navy hover:bg-cream-dark transition-colors">
                      <span className="w-12 shrink-0 text-ink-secondary tabular-nums">{clock(c.seconds)}</span>
                      <span>{c.title}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            description
          )}
          {next && (
            <a href={`#${next.kind}`} className="inline-block text-sm font-semibold text-navy underline underline-offset-4 decoration-gold decoration-2 hover:text-ink-secondary">
              Go to the {next.title.toLowerCase()}
              {next.seconds ? ` (${clock(Math.floor(next.seconds))} minutes)` : ""}
            </a>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}
