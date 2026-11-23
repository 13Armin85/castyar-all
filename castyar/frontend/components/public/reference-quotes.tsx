"use client";
import { useEffect, useState } from "react";
import type { SiteContent } from "@/lib/public-site";
import { siteNumber } from "@/lib/public-site";
export function ReferenceQuotes({ quotes }: { quotes: SiteContent[] }) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (quotes.length < 2) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const timer = setInterval(() => {
      if (!media.matches && !document.hidden)
        setActive((i) => (i + 1) % quotes.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [quotes.length]);
  if (!quotes.length) return null;
  return (
    <figure className="m-quote reveal" id="mQuote">
      {quotes.map((t, i) => (
        <div
          key={t.id}
          className={`m-q ${i === active ? "on" : ""}`}
          aria-hidden={i !== active}
        >
          <blockquote>«{t.data.text || t.summary}»</blockquote>
          <figcaption>
            {t.image && <img src={t.image} alt="" />}
            <span>
              <b>{t.data.name}</b>
              <small>{t.data.role?.split("·")[0]}</small>
            </span>
          </figcaption>
        </div>
      ))}
      <div className="m-dots">
        {quotes.map((t, i) => (
          <button
            key={t.id}
            type="button"
            className={active === i ? "on" : ""}
            onClick={() => setActive(i)}
            aria-label={`نظر ${siteNumber(i + 1)}`}
            aria-pressed={active === i}
          />
        ))}
      </div>
    </figure>
  );
}
