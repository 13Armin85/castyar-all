"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { siteDate, siteDetailLink } from "@/lib/public-site";
import { useApp } from "../app-provider";
import { SaveButton } from "./site-actions";
import { CollectionPager } from '../collection-pager';
import type {Page} from '@/lib/pagination';
type Bookmark = { kind: string; target: string; title?:string };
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
  const [savedPage,setSavedPage]=useState(1),[registrationPage,setRegistrationPage]=useState(1),[savedData,setSavedData]=useState<Page<Bookmark>|null>(null),[registrationData,setRegistrationData]=useState<Page<Registration>|null>(null);
  useEffect(() => {
    if (app.phase !== "ready") return;
    let live = true;
    setBusy(true);setError('');
    Promise.all([
      request<Page<Bookmark>>(`/site/bookmarks?page=${savedPage}&limit=12`),
      request<Page<Registration>>(`/site/registrations?page=${registrationPage}&limit=12`),
    ])
      .then(([a, b]) => {
        if (live) {
          setSaved(a.items);
          setRegistrations(b.items);
          setSavedData(a);setRegistrationData(b);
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
  }, [app.phase,app.me?.profileId,savedPage,registrationPage]);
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
                    — {s.title || s.target}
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
            <CollectionPager data={savedData} onPage={setSavedPage} busy={busy}/>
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
            <CollectionPager data={registrationData} onPage={setRegistrationPage} busy={busy}/>
          </section>
        </>
      )}
    </div>
  );
}
