"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { fa } from "@/lib/content";
interface Session {
  id: string;
  device_label: string;
  user_agent?: string;
  application_name: string;
  current: boolean;
  last_active_at: string;
  created_at: string;
}
function deviceIcon(session: Session) {
  const description = `${session.user_agent || ""} ${session.device_label || ""}`;
  if (/ipad|tablet/i.test(description)) return "tablet";
  return /android|iphone|mobile/i.test(description) ? "smartphone" : "monitor";
}
function deviceClient(agent = "") {
  const browser = /edg\//i.test(agent)
    ? "اج"
    : /opr\//i.test(agent)
      ? "اپرا"
      : /firefox\//i.test(agent)
        ? "فایرفاکس"
        : /chrome\//i.test(agent)
          ? "کروم"
          : /safari\//i.test(agent)
            ? "سافاری"
            : "";
  const system = /android/i.test(agent)
    ? "اندروید"
    : /iphone|ipad/i.test(agent)
      ? "iOS"
      : /windows/i.test(agent)
        ? "ویندوز"
        : /macintosh|mac os/i.test(agent)
          ? "macOS"
          : /linux/i.test(agent)
            ? "لینوکس"
            : "";
  return [browser, system].filter(Boolean).join(" · ");
}
function activityTime(value?: string) {
  if (!value || value.startsWith("0001-")) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("fa-IR", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
export function CentralSessions() {
  const app = useApp();
  const [enabled, setEnabled] = useState(false),
    [sessions, setSessions] = useState<Session[]>([]),
    [next, setNext] = useState(""),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState("");
  async function load(page = "") {
    setBusy(true);
    setError("");
    try {
      const result = await request<{
        sessions: Session[];
        next_page_token?: string;
      }>("/auth/sessions/list", { method: "POST", body: { page_token: page } });
      setSessions((old) =>
        page
          ? [
              ...old,
              ...result.sessions.filter(
                (session) =>
                  !old.some((existing) => existing.id === session.id),
              ),
            ]
          : result.sessions,
      );
      setNext(result.next_page_token || "");
      setLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "دریافت نشست‌ها ممکن نشد");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    request<{ provider?: string }>("/auth/config")
      .then((c) => {
        if (active && c.provider === "central") {
          setEnabled(true);
          void load();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!enabled) return null;
  const hasOtherDevices =
    sessions.some((session) => !session.current) || !!next;
  const ordered = [...sessions].sort(
    (a, b) => Number(b.current) - Number(a.current),
  );
  async function revoke(id?: string) {
    setBusy(true);
    setError("");
    try {
      await request(
        id ? "/auth/sessions/revoke" : "/auth/sessions/revoke-many",
        { method: "POST", body: id ? { session_id: id } : {} },
      );
      if (sessions.find((s) => s.id === id)?.current) {
        await app.signOut();
        return;
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "خروج از دستگاه ممکن نشد");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="p-section connected-devices"
      aria-labelledby="connectedDevicesTitle"
      aria-busy={busy}
    >
      <div className="sec-head devices-heading">
        <span className="s-ico">
          <Icon name="shield-check" />
        </span>
        <div className="devices-heading-copy">
          <h2 id="connectedDevicesTitle">دستگاه‌های متصل</h2>
          <p>دسترسی‌های فعال حساب خود را مدیریت کنید.</p>
        </div>
        {loaded && (
          <span className="devices-count">
            {next ? "حداقل " : ""}
            {fa(sessions.length)} دستگاه
          </span>
        )}
        <button
          type="button"
          className={`icon-btn devices-refresh${busy ? " is-loading" : ""}`}
          disabled={busy}
          onClick={() => void load()}
          aria-label="به‌روزرسانی دستگاه‌ها"
          title="به‌روزرسانی دستگاه‌ها"
        >
          <Icon name="refresh-cw" />
        </button>
      </div>
      {error && (
        <div className="devices-error" role="alert">
          <Icon name="circle-alert" />
          <p>{error}</p>
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => void load()}
          >
            تلاش دوباره
          </button>
        </div>
      )}
      {busy && !sessions.length && (
        <div className="devices-loading" role="status">
          <span className="jobs-spinner" />
          در حال دریافت دستگاه‌ها…
        </div>
      )}
      {loaded && !busy && !error && !sessions.length && (
        <div className="devices-empty">
          <span className="device-icon">
            <Icon name="monitor" />
          </span>
          <h3>دستگاهی برای نمایش نیست</h3>
          <p>نشست‌های فعال شما پس از به‌روزرسانی اینجا نمایش داده می‌شوند.</p>
        </div>
      )}
      {!!sessions.length && (
        <ul className="devices-list">
          {ordered.map((s) => {
            const activity = activityTime(s.last_active_at),
              client = deviceClient(s.user_agent);
            return (
              <li
                key={s.id}
                className={`device-card${s.current ? " is-current" : ""}`}
              >
                <span className="device-icon">
                  <Icon name={deviceIcon(s)} />
                </span>
                <div className="device-details">
                  <div className="device-title">
                    <h3>
                      {s.device_label ||
                        (deviceIcon(s) === "smartphone"
                          ? "تلفن همراه"
                          : deviceIcon(s) === "tablet"
                            ? "تبلت"
                            : "مرورگر وب")}
                    </h3>
                    {s.current && (
                      <span className="device-current">
                        <i aria-hidden="true" />
                        این دستگاه
                      </span>
                    )}
                  </div>
                  {client && <p className="device-client">{client}</p>}
                  <p className="device-activity">
                    <Icon name="clock-3" />
                    <span>
                      آخرین فعالیت:{" "}
                      {activity ? (
                        <time dateTime={s.last_active_at}>{activity}</time>
                      ) : (
                        "زمان ثبت نشده"
                      )}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  className="btn device-revoke"
                  disabled={busy}
                  onClick={() => void revoke(s.id)}
                  aria-label={`خروج از ${s.current ? "این دستگاه" : s.device_label || "دستگاه"}`}
                >
                  <Icon name="log-out" />
                  <span>
                    {s.current ? "خروج از این دستگاه" : "خروج از دستگاه"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {next && (
        <button
          type="button"
          className="btn devices-more"
          disabled={busy}
          onClick={() => void load(next)}
        >
          نمایش دستگاه‌های بیشتر
          <Icon name="chevron-down" />
        </button>
      )}
      {!!sessions.length && (
        <div className="devices-footer">
          <p>
            <Icon name="shield-check" />
            <span>
              {hasOtherDevices
                ? "اگر دستگاهی را نمی‌شناسید، دسترسی آن را قطع کنید."
                : "تنها همین دستگاه به حساب شما متصل است."}
            </span>
          </p>
          <button
            type="button"
            className="btn btn-danger-ghost devices-revoke-others"
            disabled={busy || !hasOtherDevices}
            onClick={() => void revoke()}
          >
            <Icon name="log-out" />
            خروج از سایر دستگاه‌ها
          </button>
        </div>
      )}
    </section>
  );
}
