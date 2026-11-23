"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { siteDate, siteDetailLink } from "@/lib/public-site";
import { useApp } from "../app-provider";
import { SaveButton } from "./site-actions";
type Bookmark = { kind: string; target: string };
type Registration = {
  id: number;
  status: string;
  title: string;
  slug: string;
  startsAt: string;
  createdAt: string;
};
export function PublicSaved() {
  const app = useApp(),
    [saved, setSaved] = useState<Bookmark[]>([]),
    [registrations, setRegistrations] = useState<Registration[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    if (app.phase !== "ready") return;
    let live = true;
    Promise.all([
      request<{ items: Bookmark[] }>("/site/bookmarks"),
      request<{ items: Registration[] }>("/site/registrations"),
    ])
      .then(([a, b]) => {
        if (live) {
          setSaved(a.items);
          setRegistrations(b.items);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [app.phase]);
  return (
    <div className="s-wrap">
      <div className="pg-head">
        <h1>ذخیره‌شده‌ها و رویدادهای من</h1>
      </div>
      {app.phase === "anonymous" ? (
        <section className="card site-text">
          <p>برای مشاهده فهرست خصوصی خود وارد شوید.</p>
          <Link
            prefetch={false}
            className="btn btn-accent"
            href="/login?next=%2Fsaved"
          >
            ورود با پیامک
          </Link>
        </section>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : busy ? (
        <p role="status">در حال دریافت…</p>
      ) : (
        <>
          <section className="card site-text">
            <h2>ذخیره‌شده‌ها</h2>
            {!saved.length ? (
              <p>هنوز موردی ذخیره نکرده‌اید.</p>
            ) : (
              saved.map((s) => (
                <div className="site-link-row" key={s.kind + s.target}>
                  <Link
                    prefetch={false}
                    href={siteDetailLink(s.kind, s.target)}
                  >
                    {
                      {
                        talent: "پروفایل هنرمند",
                        call: "فراخوان",
                        group: "گروه هنری",
                        workshop: "کارگاه",
                        article: "مطلب مجله",
                      }[s.kind]
                    }{" "}
                    — {s.target}
                  </Link>
                  <SaveButton
                    kind={s.kind}
                    target={s.target}
                    name={s.target}
                    full
                  />
                </div>
              ))
            )}
          </section>
          <section className="card site-text">
            <h2>ثبت‌نام‌های من</h2>
            {!registrations.length ? (
              <p>هنوز در رویدادی ثبت‌نام نکرده‌اید.</p>
            ) : (
              registrations.map((r) => (
                <div className="site-link-row" key={r.id}>
                  <Link
                    prefetch={false}
                    href={siteDetailLink("workshop", r.slug)}
                  >
                    {r.title}
                  </Link>
                  <span>{siteDate(r.startsAt)}</span>
                  <span>
                    {r.status === "confirmed"
                      ? "ثبت‌نام تأییدشده"
                      : r.status === "cancelled"
                        ? "لغوشده"
                        : "رزروشده"}
                  </span>
                </div>
              ))
            )}
          </section>
        </>
      )}
    </div>
  );
}
