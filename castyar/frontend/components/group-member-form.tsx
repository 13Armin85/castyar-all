"use client";
import { useRef, useState } from "react";
import { request } from "@/lib/api";
import { Icon } from "./icon";

export interface GroupMember {
  name: string;
  pid: string;
  profileId?: number;
}
type Identity = { profileId: number; name: string; handle: string };

export function GroupMemberForm({
  initial,
  taken,
  leaderHandle,
  onConfirm,
  onCancel,
}: {
  initial: GroupMember;
  taken: GroupMember[];
  leaderHandle: string;
  onConfirm: (member: GroupMember) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial.pid);
  const [result, setResult] = useState<Identity | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  async function find(event: React.FormEvent) {
    event.preventDefault();
    const handle = value.trim().replace(/^@/, "").toLowerCase();
    const version = ++generation.current;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const person = await request<Identity>(
        "/members/" + encodeURIComponent(handle),
        { timeout: 15000 },
      );
      if (version !== generation.current) return;
      if (person.handle === leaderHandle)
        throw new Error("شما به‌عنوان سرپرست، از قبل عضو گروه هستید.");
      if (taken.some((m) => m.profileId === person.profileId))
        throw new Error("این فرد قبلاً به گروه اضافه شده است.");
      setResult(person);
    } catch (e) {
      if (version === generation.current)
        setError(e instanceof Error ? e.message : "جست‌وجو ممکن نشد.");
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }
  return (
    <div className="member-picker member-form">
      <div className="member-picker-heading">
        <span className="s-ico">
          <Icon name="user-round-plus" />
        </span>
        <div>
          <h4>انتخاب عضو با آیدی</h4>
          <p>آیدی را وارد کنید و پیش از افزودن، نام فرد را بررسی کنید.</p>
        </div>
      </div>
      <form onSubmit={find} className="member-search-form">
        <div className="field">
          <label htmlFor="member-pid">
            آیدی کست‌یار عضو <em>*</em>
          </label>
          <div className="handle-input-wrap" dir="ltr">
            <span aria-hidden="true">@</span>
            <input
              className="input"
              id="member-pid"
              dir="ltr"
              placeholder="sara_art"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              minLength={4}
              maxLength={30}
              pattern="[a-zA-Z][a-zA-Z0-9_]{3,29}"
              required
              value={value}
              aria-invalid={!!error}
              aria-describedby="member-search-hint member-search-error"
              onChange={(e) => {
                generation.current++;
                setValue(e.target.value.replace(/^@/, ""));
                setResult(null);
                setBusy(false);
                setError("");
              }}
            />
          </div>
          <p className="hint" id="member-search-hint">
            عضو می‌تواند آیدی خود را از بخش «حساب کاربری» برای شما بفرستد.
          </p>
        </div>
        <button
          className="btn member-search-button"
          disabled={busy || !value.trim()}
          type="submit"
        >
          <Icon name="search-check" />
          {busy ? "در حال جست‌وجو…" : "جست‌وجوی عضو"}
        </button>
      </form>
      <p id="member-search-error" className="handle-error" role="alert">
        {error}
      </p>
      <div aria-live="polite" aria-busy={busy}>
        {result && (
          <div className="member-match" data-testid="member-match">
            <span className="member-match-avatar">
              <Icon name="user-round" />
            </span>
            <div>
              <b>{result.name}</b>
              <span className="member-pid" dir="ltr">
                @{result.handle}
              </span>
            </div>
            <span className="member-match-check">
              <Icon name="check" />
              کاربر سامانه
            </span>
          </div>
        )}
      </div>
      <div className="member-picker-actions">
        <button
          className="btn btn-accent"
          type="button"
          disabled={!result || busy}
          onClick={() => {
            if (result)
              onConfirm({
                name: result.name,
                pid: result.handle,
                profileId: result.profileId,
              });
          }}
        >
          <Icon name="user-round-plus" />
          {initial.profileId ? "ذخیره عضو" : "افزودن به گروه"}
        </button>
        <button
          className="btn"
          type="button"
          onClick={() => {
            generation.current++;
            onCancel();
          }}
        >
          انصراف
        </button>
      </div>
    </div>
  );
}
