"use client";
import { useState } from "react";
import { calendar, MONTHS, longDate } from "@/lib/calendar";
import { fa, toEn } from "@/lib/content";
import type { Birth } from "@/lib/types";
import { Dialog } from "./dialog";
import { Icon } from "./icon";

export function parseProjectDate(value: string): Birth | null {
  const parts = toEn(value || "").match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (!parts) return null;
  const [y, m, d] = parts.slice(1).map(Number);
  return y >= 1300 &&
    y <= 1600 &&
    m >= 1 &&
    m <= 12 &&
    d >= 1 &&
    d <= calendar.monthLen(y, m)
    ? { y, m, d }
    : null;
}
export function ProjectDatePicker({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const today = calendar.today();
  const initial = parseProjectDate(value) || today;
  const [view, setView] = useState(initial);
  const selected = parseProjectDate(value);
  const offset = calendar.firstDow(view.y, view.m);
  const close = () => setOpen(false);
  const move = (delta: number) => {
    const index = view.y * 12 + view.m - 1 + delta;
    setView({ y: Math.floor(index / 12), m: (index % 12) + 1, d: 1 });
  };
  return (
    <>
      <button
        id={id}
        data-f={id}
        type="button"
        className="input project-date-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setView(parseProjectDate(value) || today);
          setOpen(true);
        }}
      >
        <span>
          {selected ? longDate(selected) : value || "انتخاب تاریخ شمسی"}
        </span>
        <Icon name="calendar" />
      </button>
      <Dialog
        id={`${id}-dialog`}
        open={open}
        onClose={close}
        labelledBy={`${id}-title`}
        className="modal cal-modal"
        closeAttribute="data-close-project-date"
      >
        <div className="modal-head">
          <div>
            <h3 id={`${id}-title`}>{label}</h3>
            <p>تقویم هجری شمسی</p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="بستن تقویم"
            onClick={close}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">
          <div className="cal-nav">
            <button
              type="button"
              className="icon-btn"
              aria-label="ماه قبل"
              disabled={view.y === 1300 && view.m === 1}
              onClick={() => move(-1)}
            >
              <Icon name="chevron-right" />
            </button>
            <select
              className="select"
              aria-label="ماه"
              value={view.m}
              onChange={(e) => setView({ ...view, m: +e.target.value })}
            >
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              className="select"
              aria-label="سال"
              value={view.y}
              onChange={(e) => setView({ ...view, y: +e.target.value })}
            >
              {Array.from({ length: 301 }, (_, i) => 1300 + i).map((y) => (
                <option key={y} value={y}>
                  {fa(y)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="icon-btn"
              aria-label="ماه بعد"
              disabled={view.y === 1600 && view.m === 12}
              onClick={() => move(1)}
            >
              <Icon name="chevron-left" />
            </button>
          </div>
          <div className="cal-week">
            {["ش", "ی", "د", "س", "چ", "پ", "ج"].map((d, i) => (
              <span key={i} className={i === 6 ? "fri" : undefined}>
                {d}
              </span>
            ))}
          </div>
          <div className="cal-days">
            {Array.from({ length: offset }, (_, i) => (
              <span key={`empty-${i}`} className="cd-empty" />
            ))}
            {Array.from(
              { length: calendar.monthLen(view.y, view.m) },
              (_, i) => i + 1,
            ).map((d) => (
              <button
                type="button"
                key={d}
                data-day={d}
                aria-label={longDate({ y: view.y, m: view.m, d })}
                aria-pressed={
                  selected?.y === view.y &&
                  selected.m === view.m &&
                  selected.d === d
                }
                className={`cd ${selected?.y === view.y && selected.m === view.m && selected.d === d ? "sel" : ""} ${today.y === view.y && today.m === view.m && today.d === d ? "today" : ""}`}
                onClick={() => {
                  onChange(
                    `${view.y}/${String(view.m).padStart(2, "0")}/${String(d).padStart(2, "0")}`,
                  );
                  close();
                }}
              >
                {fa(d)}
              </button>
            ))}
          </div>
        </div>
        <div className="modal-foot cal-foot">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              onChange("");
              close();
            }}
          >
            پاک کردن تاریخ
          </button>
          <button type="button" className="btn" onClick={() => setView(today)}>
            امروز
          </button>
          <button type="button" className="btn btn-ghost" onClick={close}>
            بستن
          </button>
        </div>
      </Dialog>
    </>
  );
}
