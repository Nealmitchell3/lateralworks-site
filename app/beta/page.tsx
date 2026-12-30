import type { Metadata } from "next";
import BetaPortal from "./BetaPortal";

// Private page: not in the nav, sitemap or site search, and marked noindex.
export const metadata: Metadata = {
  title: "projectAccelerator.ai Beta Program",
  description: "Private page. Access is by invitation from lateralworks.",
  robots: { index: false, follow: false, nocache: true },
};

export default function BetaPage() {
  return (
    <div data-pagefind-ignore="all">
      <section className="bg-navy pt-32 pb-14 lg:pt-40 lg:pb-16">
        <div className="max-w-8xl mx-auto px-6 lg:px-10">
          <p className="inline-block border border-gold text-gold text-[12px] font-semibold uppercase tracking-widest px-3 py-1.5 mb-7">
            Proprietary and Confidential
          </p>
          <h1 className="font-semibold tracking-tight text-white text-3xl sm:text-4xl lg:text-6xl mb-6 max-w-5xl break-words">
            projectAccelerator.ai Beta Program
          </h1>
          <p className="text-base font-light text-white/70 max-w-2xl leading-relaxed">
            This is a private page. lateralworks gives access by invitation, to share current
            development work. Please do not share your access, or anything you see here, with
            anyone else.
          </p>
        </div>
      </section>

      <BetaPortal />

      <section className="bg-cream-dark border-t border-border py-8">
        <div className="max-w-8xl mx-auto px-6 lg:px-10">
          <p className="text-[13px] text-ink-secondary leading-relaxed">
            <strong className="font-semibold text-navy">Proprietary and Confidential.</strong>{" "}
            © {new Date().getFullYear()} lateralworks. All rights reserved.
          </p>
        </div>
      </section>
    </div>
  );
}
