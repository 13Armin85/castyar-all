"use client";
import { useState } from "react";
import { useApp } from "./app-provider";
import { request } from "@/lib/api";
import { Icon } from "./icon";

export function AccountHandle() {
  const app = useApp();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = app.me?.handle || "";
  const value = draft ?? current;
  const canonical = value.trim().replace(/^@/, "").toLowerCase();
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || canonical === current) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<{ handle: string }>("/me/handle", {
        method: "PUT",
        body: { handle: canonical, expectedHandle: current },
      });
      app.setHandle(result.handle);
      setDraft(null);
      app.toast("آیدی شما ذخیره شد.", "circle-check-big");
    } catch (e) {
      setError(e instanceof Error ? e.message : "ذخیره آیدی ممکن نشد.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="p-section account-handle"
      aria-labelledby="handle-title"
    >
      <div className="sec-head">
        <span className="s-ico">
          <Icon name="at-sign" />
        </span>
        <div>
          <h2 id="handle-title">آیدی کست‌یار من</h2>
          <p className="hint">
            با این آیدی، دیگران شما را به گروه هنری خود معرفی می‌کنند.
          </p>
        </div>
      </div>
      <form onSubmit={save} className="handle-form">
        <div className="field">
          <label htmlFor="account-handle">آیدی یکتا</label>
          <div className="handle-input-wrap" dir="ltr">
            <span aria-hidden="true">@</span>
            <input
              id="account-handle"
              className="input"
              dir="ltr"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              minLength={4}
              maxLength={30}
              pattern="[a-zA-Z][a-zA-Z0-9_]{3,29}"
              required
              value={value}
              disabled={busy || !current}
              aria-invalid={!!error}
              aria-describedby="handle-hint handle-error"
              onChange={(e) => {
                setDraft(e.target.value.replace(/^@/, ""));
                setError("");
              }}
            />
          </div>
          <p id="handle-hint" className="hint">
            ۴ تا ۳۰ کاراکتر؛ حروف لاتین، عدد و زیرخط. با حرف شروع شود. بزرگی
            حروف تفاوتی ندارد.
          </p>
        </div>
        <button
          className="btn btn-accent"
          disabled={busy || !current || canonical === current}
          type="submit"
        >
          <Icon name="check" />
          {busy ? "در حال ذخیره…" : "ذخیره آیدی"}
        </button>
      </form>
      <p className="handle-error" id="handle-error" role="alert">
        {error}
      </p>
    </section>
  );
}
