"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { GDG_REGIONS, GDG_STATEMENT, GDG_STATEMENT_URL, gdgDonateUrl, guessRegion, type GdgRegion } from "./gdg-donate";

// "Donate" opens a picker of the donor's tax country, preselected from the
// browser's time zone, then links to GDG's donate page for that country in
// a new tab. Never redirects on its own. rel="noopener" (not noreferrer) so
// GDG's analytics can see visitors came from this page. The dialog is
// portalled to <body>: inside the sticky header, its backdrop-blur would
// trap a fixed overlay within the header's box.
export function DonateButton({ className, testId }: { className: string; testId: string }) {
  const [open, setOpen] = useState(false);
  const [region, setRegion] = useState<GdgRegion | null>(null);

  const openPicker = () => {
    // read on click, not during render: the page is rendered on the server,
    // which has no visitor time zone
    setRegion(guessRegion(Intl.DateTimeFormat().resolvedOptions().timeZone));
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button type="button" onClick={openPicker} className={className} data-testid={testId}>
        Donate
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4" onClick={() => setOpen(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="donate-title"
              className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 text-left shadow-xl"
              onClick={(e) => e.stopPropagation()}
              data-testid="donate-dialog"
            >
              <div className="mb-4 flex items-start justify-between gap-4">
                <h2 id="donate-title" className="text-xl font-bold text-zinc-900">
                  Donate to LIFTeracy
                </h2>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-2xl leading-none text-zinc-500 hover:text-zinc-900">
                  ×
                </button>
              </div>
              <p className="mb-4 text-sm leading-relaxed text-zinc-700">
                Donations go to Global Development Group for the J1286N Lifteracy project in India, not to LIFTeracy Inc. Global Development Group issues your receipt.
              </p>
              <fieldset>
                <legend className="mb-2 text-sm font-semibold text-zinc-900">I’m donating as a taxpayer in:</legend>
                <div className="flex flex-col gap-2">
                  {GDG_REGIONS.map((r) => (
                    <label
                      key={r.region}
                      className={"flex cursor-pointer gap-3 rounded-lg border p-3 " + (region === r.region ? "border-brand-ink bg-brand-soft" : "border-zinc-200 hover:border-zinc-400")}
                    >
                      <input type="radio" name="donate-region" value={r.region} checked={region === r.region} onChange={() => setRegion(r.region)} className="mt-1 accent-brand-ink" />
                      <span>
                        <span className="block font-semibold text-zinc-900">{r.country}</span>
                        <span className="block text-sm text-zinc-600">{r.tax}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="mt-3 text-sm text-zinc-600">Tax benefits are only available in these four countries. You can give from anywhere through any of them.</p>
              {region ? (
                <a
                  href={gdgDonateUrl(region)}
                  target="_blank"
                  rel="noopener"
                  className="mt-5 block rounded-full bg-brand-ink px-5 py-2.5 text-center font-semibold text-white shadow-sm transition-colors hover:bg-brand-deep"
                  data-testid="donate-continue"
                >
                  Continue to Global Development Group
                </a>
              ) : (
                <span className="mt-5 block rounded-full bg-zinc-200 px-5 py-2.5 text-center font-semibold text-zinc-500" data-testid="donate-continue">
                  Choose a country to continue
                </span>
              )}
              <p className="mt-5 text-xs leading-relaxed text-zinc-500" data-testid="gdg-statement">
                {GDG_STATEMENT}{" "}
                <a href={GDG_STATEMENT_URL} target="_blank" rel="noopener" className="underline hover:text-zinc-900">
                  {GDG_STATEMENT_URL}
                </a>
                .
              </p>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
