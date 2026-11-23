"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { request } from "@/lib/api";
import type { Notice } from "@/lib/types";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
export function NotificationsPage() {
  const app = useApp(),
    router = useRouter(),
    [items, setItems] = useState<Notice[]>([]),
    [next, setNext] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const load = useCallback(async (before = "") => {
    setBusy(true);
    try {
      const data = await request<{ items: Notice[]; next: string }>(
        "/notifications/inbox" +
          (before ? "?before=" + encodeURIComponent(before) : ""),
      );
      setItems((prev) =>
        before
          ? [
              ...prev,
              ...data.items.filter((n) => !prev.some((p) => p.id === n.id)),
            ]
          : data.items,
      );
      setNext(data.next);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "دریافت اعلان‌ها ممکن نشد");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const timer=setTimeout(()=>{if (app.phase === "ready") void load()},0);
    return ()=>clearTimeout(timer);
  }, [app.phase, load]);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>اعلان‌ها</h1>
          <p>رویدادها و پیگیری‌های حساب شما.</p>
        </div>
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            await app.readNotices(0);
            await load();
          }}
        >
          همه خوانده شد
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <section className="card notification-inbox">
        {items.map((n) => (
          <button
            key={n.id}
            className={`n-item ${n.u ? "unread" : ""}`}
            onClick={async () => {
              await app.readNotices(n.id);
              router.push(
                n.href?.startsWith("/") && !n.href.startsWith("//")
                  ? n.href
                  : "/history",
              );
            }}
          >
            <span className="n-ico">
              <Icon name={n.i} />
            </span>
            <span>
              <b>{n.t}</b>
              <small>{n.s}</small>
              {n.createdAt && (
                <time dateTime={n.createdAt}>
                  {new Date(n.createdAt).toLocaleString("fa-IR", {
                    timeZone: "Asia/Tehran",
                  })}
                </time>
              )}
            </span>
          </button>
        ))}
        {!items.length && !busy && <p>اعلانی ندارید.</p>}
        {busy && <p role="status">در حال دریافت اعلان‌ها…</p>}
        {next && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => void load(next)}
          >
            اعلان‌های قدیمی‌تر
          </button>
        )}
      </section>
    </div>
  );
}
