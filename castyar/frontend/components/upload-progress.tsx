"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { getUploads, getServerUploads, subscribeUploads } from "@/lib/upload-progress";
import { fa } from "@/lib/content";
import { Icon } from "./icon";

/** Same ring, dimmed preview and bottom bar as the reference, driven by network progress. */
export function UploadProgress({ file, kind, pending = false }: { file?: File; kind?: string; pending?: boolean }) {
  const active = useSyncExternalStore(subscribeUploads, getUploads, getServerUploads);
  const state = active.find((item) => file ? item.file === file : item.kind === kind);
  if (!state && !pending) return null;
  const percent = state?.percent || 0;
  const label = state?.processing ? "در حال پردازش…" : "در حال بارگذاری…";
  return (
    <div className="t-load" data-upload-active="" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${fa(percent)}٪، ${label}`}>
      <div className="t-ring" aria-hidden="true">
        <svg viewBox="0 0 62 62">
          <circle className="bg" cx="31" cy="31" r="26" />
          <circle className="fg" cx="31" cy="31" r="26" style={{ strokeDashoffset: 163.36 * (1 - percent / 100) }} />
        </svg>
        <span>{fa(percent)}٪</span>
      </div>
      <small>{label}</small>
      <div className="t-bar" aria-hidden="true"><i style={{ width: `${percent}%` }} /></div>
    </div>
  );
}

export function PendingUpload({ file }: { file: File }) {
  const [url, setURL] = useState("");
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const preview = URL.createObjectURL(file);
    const timer=setTimeout(()=>setURL(preview),0);
    return () => {clearTimeout(timer);URL.revokeObjectURL(preview)};
  }, [file]);
  return (
    <div className="thumb skill-media-thumb loading" aria-busy="true">
      {url ? <img src={url} alt={file.name} /> : <div className="upload-file-preview"><Icon name={file.type.startsWith("video/") ? "video" : "upload"} /><small>{file.name}</small></div>}
      <UploadProgress file={file} pending />
    </div>
  );
}
