"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { useApp } from "./app-provider";
interface Session {
  id: string;
  device_label: string;
  application_name: string;
  current: boolean;
  last_active_at: string;
  created_at: string;
}
export function CentralSessions() {
  const app = useApp();
  const [enabled, setEnabled] = useState(false),
    [sessions, setSessions] = useState<Session[]>([]),
    [next, setNext] = useState(""),
    [busy, setBusy] = useState(false),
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
        page ? [...old, ...result.sessions] : result.sessions,
      );
      setNext(result.next_page_token || "");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "ط¯ط±غŒط§ظپطھ ظ†ط´ط³طھâ€Œظ‡ط§ ظ…ظ…ع©ظ† ظ†ط´ط¯",
      );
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
      setError(
        e instanceof Error ? e.message : "ظ„ط؛ظˆ ظ†ط´ط³طھ ظ…ظ…ع©ظ† ظ†ط´ط¯",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="p-section" aria-busy={busy}>
      <h2>ط¯ط³طھع¯ط§ظ‡â€Œظ‡ط§غŒ ظ…طھطµظ„</h2>
      <p>ظ†ط´ط³طھâ€Œظ‡ط§غŒ ظپط¹ط§ظ„ ط­ط³ط§ط¨ ط´ظ…ط§ ط¯ط± ع©ط³طھâ€ŒغŒط§ط±</p>
      <p role="alert">{error}</p>
      <ul>
        {sessions.map((s) => (
          <li key={s.id}>
            <span>
              {s.device_label || "ط¯ط³طھع¯ط§ظ‡ ط¨ط¯ظˆظ† ظ†ط§ظ…"}
              {s.current ? " â€” ط§غŒظ† ط¯ط³طھع¯ط§ظ‡" : ""}
            </span>{" "}
            <button
              className="auth-switch"
              disabled={busy}
              onClick={() => void revoke(s.id)}
            >
              ط®ط±ظˆط¬ ط§ط² ط¯ط³طھع¯ط§ظ‡
            </button>
          </li>
        ))}
      </ul>
      {next && (
        <button disabled={busy} onClick={() => void load(next)}>
          ظ†ظ…ط§غŒط´ ط¨غŒط´طھط±
        </button>
      )}
      <button
        className="auth-switch"
        disabled={busy}
        onClick={() => void revoke()}
      >
        ط®ط±ظˆط¬ ط§ط² ط³ط§غŒط± ط¯ط³طھع¯ط§ظ‡â€Œظ‡ط§
      </button>
    </section>
  );
}
