"use client";
import { useState } from "react";
import { useApp } from "./app-provider";
import { request } from "@/lib/api";

export function OwnedProfileSelect() {
  const app = useApp(), [busy, setBusy] = useState(false);
  const profiles = app.me?.profiles || [];
  if (profiles.length < 2) return null;
  return (
    <label className="owned-profile-select">
      <span>پروفایل فعال</span>
      <select
        aria-label="انتخاب پروفایل"
        value={app.me?.profileId || ""}
        disabled={busy || app.accountSaving || app.profileSaving}
        onChange={async (event) => {
          if (app.accountDirty || app.profileDirty) {
            app.toast("ابتدا تغییرات این پروفایل را ذخیره کنید.");
            return;
          }
          setBusy(true);
          try {
            await request("/me/profiles/select", { method: "POST", body: { id: Number(event.target.value) } });
            // Reset every page's profile-scoped drafts and cached state.
            window.location.assign("/dashboard");
          } catch {
            app.toast("تغییر پروفایل انجام نشد؛ دوباره تلاش کنید.");
          } finally { setBusy(false); }
        }}
      >
        {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}{p.profileType ? ` · ${p.profileType}` : ""}</option>)}
      </select>
    </label>
  );
}
