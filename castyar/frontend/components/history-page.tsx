"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { ExpiredBanner } from "./expired-banner";
import { request } from "@/lib/api";
import {CollectionPager} from './collection-pager';
import type {Page} from '@/lib/pagination';
interface Event {
  id: number;
  title: string;
  description: string;
  icon: string;
  createdAt: string;
}
export function HistoryPage() {
  const app = useApp(),
    [items, setItems] = useState<Event[] | null>(null),
    [error, setError] = useState(false);
  const [page,setPage]=useState(1),[data,setData]=useState<Page<Event>|null>(null);
  useEffect(() => {
    if (app.phase !== "ready") return;
    let active = true;
    setItems(null);setError(false);
    request<Page<Event>>(`/history?page=${page}&limit=24`)
      .then((data) => {
        if (active) {setItems(data.items);setData(data)}
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [app.phase,app.me?.profileId,page]);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>تاریخچه حساب</h1>
          <p>رویدادهای مهم حساب کاربری شما به ترتیب زمان.</p>
        </div>
      </div>
      <ExpiredBanner />
      <section className="card panel-box skills-content">
        {error ? (
          <p role="alert">دریافت تاریخچه ممکن نشد. صفحه را تازه کنید.</p>
        ) : items === null ? (
          <p role="status">در حال دریافت تاریخچه…</p>
        ) : !items.length ? (
          <p>رویدادی ثبت نشده است.</p>
        ) : (
          <ol className="hist-timeline">
            {items.map((e, i) => (
              <li
                key={`${e.id}-${e.createdAt}`}
                className={`rise${i === 0 ? " is-latest" : ""}`}
                style={
                  {
                    "--i": i,
                    "--tone": "var(--accent)",
                    "--tone-soft": "var(--accent-soft)",
                  } as CSSProperties
                }
              >
                <span className="hist-ico">
                  <Icon name={e.icon} />
                </span>
                <div className="hist-body">
                  <div className="hist-meta">
                    <h3>{e.title}</h3>
                    <time dateTime={e.createdAt}>
                      {new Date(e.createdAt).toLocaleDateString("fa-IR", {
                        timeZone: "Asia/Tehran",
                      })}
                    </time>
                  </div>
                  <p>{e.description}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
      <CollectionPager data={data} onPage={setPage} busy={items===null}/>
    </div>
  );
}
