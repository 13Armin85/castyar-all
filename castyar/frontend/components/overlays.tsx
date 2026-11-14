"use client";
import { CenteredSelect } from "./centered-select";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useApp } from "./app-provider";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { calendar, MONTHS, longDate } from "@/lib/calendar";
import { fa, MAX_FILE, OK_TYPES } from "@/lib/content";
import type { Birth } from "@/lib/types";
function CalendarPicker() {
  const app = useApp(),
    today = calendar.today(),
    initial = app.account.birth;
  const [year, setYear] = useState(initial?.y || today.y - 25),
    [month, setMonth] = useState(initial?.m || today.m),
    [selected, setSelected] = useState<Birth | null>(initial);
  const offset = calendar.firstDow(year, month),
    close = () => app.setCalendarOpen(false);
  function move(delta: number) {
    const date = month + delta;
    if (date < 1) {
      setYear(year - 1);
      setMonth(12);
    } else if (date > 12) {
      setYear(year + 1);
      setMonth(1);
    } else setMonth(date);
  }
  return (
    <Dialog
      id="calWrap"
      open
      onClose={close}
      labelledBy="calTitle"
      className="modal cal-modal"
      closeAttribute="data-close-cal"
    >
      <div className="modal-head">
        <div>
          <h3 id="calTitle">انتخاب تاریخ تولد</h3>
          <p>تقویم هجری شمسی</p>
        </div>
        <button
          className="icon-btn"
          data-close-cal=""
          aria-label="بستن"
          onClick={close}
        >
          <Icon name="x" />
        </button>
      </div>
      <div className="modal-body">
        <div className="cal-nav">
          <button
            className="icon-btn"
            id="calPrev"
            aria-label="ماه قبل"
            disabled={year === today.y - 90 && month === 1}
            onClick={() => move(-1)}
          >
            <Icon name="chevron-right" />
          </button>
          <span className="va-select">
            <CenteredSelect
              id="calMonth"
              aria-label="ماه"
              value={month}
              onChange={(e) => setMonth(+e.target.value)}
            >
              {MONTHS.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </CenteredSelect>
            <Icon name="chevron-down" />
          </span>
          <span className="va-select">
            <CenteredSelect
              id="calYear"
              aria-label="سال"
              value={year}
              onChange={(e) => {
                const y = +e.target.value;
                setYear(y);
                if (y === today.y && month > today.m) setMonth(today.m);
              }}
            >
              {Array.from({ length: 91 }, (_, i) => today.y - i).map((y) => (
                <option key={y} value={y}>
                  {fa(y)}
                </option>
              ))}
            </CenteredSelect>
            <Icon name="chevron-down" />
          </span>
          <button
            className="icon-btn"
            id="calNext"
            aria-label="ماه بعد"
            disabled={year === today.y && month === today.m}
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
        <div className="cal-days" id="calDays">
          {Array.from({ length: offset }, (_, i) => (
            <span key={"empty" + i} className="cd-empty" />
          ))}
          {Array.from(
            { length: calendar.monthLen(year, month) },
            (_, i) => i + 1,
          ).map((d) => (
            <button
              type="button"
              key={d}
              className={`cd ${selected?.y === year && selected.m === month && selected.d === d ? "sel" : ""} ${today.y === year && today.m === month && today.d === d ? "today" : ""} ${(offset + d - 1) % 7 === 6 ? "fri" : ""}`}
              data-d={d}
              disabled={
                year > today.y ||
                (year === today.y &&
                  (month > today.m || (month === today.m && d > today.d)))
              }
              onClick={() => setSelected({ y: year, m: month, d })}
            >
              {fa(d)}
            </button>
          ))}
        </div>
      </div>
      <div className="modal-foot cal-foot">
        <span className="cal-picked">
          <Icon name="calendar-check" />
          <b id="calPicked">
            {selected ? longDate(selected) : "روزی انتخاب نشده"}
          </b>
        </span>
        <button className="btn btn-ghost" data-close-cal="" onClick={close}>
          انصراف
        </button>
        <button
          className="btn btn-accent"
          id="calDone"
          disabled={!selected}
          onClick={() => {
            if (selected) {
              app.editAccount({ birth: selected });
              close();
            }
          }}
        >
          <Icon name="check" />
          ثبت تاریخ
        </button>
      </div>
    </Dialog>
  );
}
type Crop = { x: number; y: number; s: number };
type Picture = {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  scale: number;
};
function Cropper({ file, onOther }: { file: File; onOther: () => void }) {
  const app = useApp(),
    stage = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    picture = useRef<Picture | null>(null),
    drag = useRef<{ h: string; sx: number; sy: number; c: Crop } | null>(null);
  const [crop, setCrop] = useState<Crop>({ x: 0, y: 0, s: 100 }),
    [size, setSize] = useState({ width: 0, height: 0 }),
    [preview, setPreview] = useState(""),
    [busy, setBusy] = useState(false);
  const toast = app.toast,
    setCropFile = app.setCropFile;
  const close = () => setCropFile(null);
  function layout(source: HTMLCanvasElement) {
    if (!canvas.current || !stage.current) return;
    const maxW = Math.min(
        560,
        (stage.current.parentElement?.clientWidth || 604) - 44,
      ),
      maxH = Math.min(420, window.innerHeight * 0.5),
      scale = Math.min(maxW / source.width, maxH / source.height),
      width = Math.round(source.width * scale),
      height = Math.round(source.height * scale);
    canvas.current.width = width;
    canvas.current.height = height;
    canvas.current.getContext("2d")?.drawImage(source, 0, 0, width, height);
    picture.current = { canvas: source, width, height, scale };
    setSize({ width, height });
    const s = Math.round(Math.min(width, height) * 0.8);
    setCrop({ x: (width - s) / 2, y: (height - s) / 2, s });
  }
  useEffect(() => {
    let cancelled = false;
    const url = URL.createObjectURL(file),
      img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const m = Math.min(1, 2000 / Math.max(img.width, img.height)),
        source = document.createElement("canvas");
      source.width = Math.round(img.width * m);
      source.height = Math.round(img.height * m);
      source
        .getContext("2d")
        ?.drawImage(img, 0, 0, source.width, source.height);
      layout(source);
    };
    img.onerror = () => {
      if (!cancelled) {
        toast("خواندن تصویر ممکن نشد", "circle-alert", true);
        setCropFile(null);
      }
    };
    img.src = url;
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [file, toast, setCropFile]);
  useEffect(() => {
    const resize = () => {
      if (picture.current) layout(picture.current.canvas);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    const p = picture.current;
    if (!p) return;
    const out = document.createElement("canvas");
    out.width = out.height = 120;
    const k = 1 / p.scale;
    out
      .getContext("2d")
      ?.drawImage(
        p.canvas,
        crop.x * k,
        crop.y * k,
        crop.s * k,
        crop.s * k,
        0,
        0,
        120,
        120,
      );
    setPreview(out.toDataURL("image/jpeg", 0.9));
  }, [crop]);
  function change(value: Crop) {
    const p = picture.current;
    if (!p) return;
    const s = Math.max(
      Math.min(50, p.width, p.height),
      Math.min(value.s, p.width, p.height),
    );
    setCrop({
      s,
      x: Math.max(0, Math.min(value.x, p.width - s)),
      y: Math.max(0, Math.min(value.y, p.height - s)),
    });
  }
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current,
      p = picture.current;
    if (!d || !p) return;
    const dx = event.clientX - d.sx,
      dy = event.clientY - d.sy,
      c = d.c;
    if (!d.h) {
      change({ ...c, x: c.x + dx, y: c.y + dy });
      return;
    }
    const sx = d.h.includes("e") ? 1 : -1,
      sy = d.h.includes("s") ? 1 : -1,
      ax = sx > 0 ? c.x : c.x + c.s,
      ay = sy > 0 ? c.y : c.y + c.s,
      max = Math.min(sx > 0 ? p.width - ax : ax, sy > 0 ? p.height - ay : ay),
      s = Math.max(
        Math.min(50, max),
        Math.min(c.s + Math.max(dx * sx, dy * sy), max),
      );
    change({ s, x: sx > 0 ? ax : ax - s, y: sy > 0 ? ay : ay - s });
  }
  async function done() {
    const p = picture.current;
    if (!p) return;
    setBusy(true);
    try {
      const out = document.createElement("canvas");
      out.width = out.height = 480;
      const k = 1 / p.scale;
      out
        .getContext("2d")
        ?.drawImage(
          p.canvas,
          crop.x * k,
          crop.y * k,
          crop.s * k,
          crop.s * k,
          0,
          0,
          480,
          480,
        );
      const blob = await new Promise<Blob>((resolve, reject) =>
        out.toBlob(
          (value) =>
            value ? resolve(value) : reject(new Error("خواندن تصویر ممکن نشد")),
          "image/jpeg",
          0.9,
        ),
      );
      app.chooseAvatar(new File([blob], "avatar.jpg", { type: "image/jpeg" }));
      close();
    } catch (error) {
      app.report(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      id="cropWrap"
      open
      onClose={close}
      busy={busy}
      labelledBy="cropTitle"
      className="modal crop-modal"
      closeAttribute="data-close-crop"
    >
      <div className="modal-head">
        <div>
          <h3 id="cropTitle">تنظیم تصویر پروفایل</h3>
          <p>
            کادر مربع را جابه‌جا کنید یا از گوشه‌ها اندازه‌اش را تغییر دهید.
          </p>
        </div>
        <button
          className="icon-btn"
          data-close-crop=""
          aria-label="بستن"
          onClick={close}
        >
          <Icon name="x" />
        </button>
      </div>
      <div className="modal-body">
        <div
          className="crop-stage"
          id="cropStage"
          ref={stage}
          style={{
            width: size.width || undefined,
            height: size.height || undefined,
          }}
        >
          <canvas id="cropCanvas" ref={canvas} />
          <div
            className="crop-box"
            id="cropBox"
            tabIndex={0}
            aria-label="کادر برش؛ با کلیدهای جهت جابه‌جا کنید"
            style={{ left: crop.x, top: crop.y, width: crop.s, height: crop.s }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {
                h: (event.target as HTMLElement).dataset.h || "",
                sx: event.clientX,
                sy: event.clientY,
                c: { ...crop },
              };
            }}
            onPointerMove={move}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 10 : 2,
                moves: Record<string, number[]> = {
                  ArrowLeft: [-step, 0],
                  ArrowRight: [step, 0],
                  ArrowUp: [0, -step],
                  ArrowDown: [0, step],
                },
                m = moves[event.key];
              if (m) {
                event.preventDefault();
                change({ ...crop, x: crop.x + m[0], y: crop.y + m[1] });
              }
              if (["+", "=", "-"].includes(event.key)) {
                event.preventDefault();
                const s = event.key === "-" ? -8 : 8;
                change({ s: crop.s + s, x: crop.x - s / 2, y: crop.y - s / 2 });
              }
            }}
          >
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className={"g g" + i} />
            ))}
            {["nw", "ne", "sw", "se"].map((h) => (
              <span key={h} className="h" data-h={h} />
            ))}
          </div>
        </div>
        <div className="crop-tools">
          <button
            className="btn btn-sm"
            id="cropRotate"
            onClick={() => {
              const p = picture.current;
              if (!p) return;
              const rotated = document.createElement("canvas");
              rotated.width = p.canvas.height;
              rotated.height = p.canvas.width;
              const context = rotated.getContext("2d");
              context?.translate(rotated.width, 0);
              context?.rotate(Math.PI / 2);
              context?.drawImage(p.canvas, 0, 0);
              layout(rotated);
            }}
          >
            <Icon name="rotate-cw" />
            چرخاندن
          </button>
          <button className="btn btn-sm" id="cropOther" onClick={onOther}>
            <Icon name="image-plus" />
            انتخاب تصویر دیگر
          </button>
          <div className="crop-preview">
            {preview && <img id="cropPrev" src={preview} alt="پیش‌نمایش برش" />}
            <small>پیش‌نمایش</small>
          </div>
        </div>
      </div>
      <div className="modal-foot">
        <button className="btn btn-ghost" data-close-crop="" onClick={close}>
          انصراف
        </button>
        <button
          className="btn btn-accent"
          id="cropDone"
          disabled={busy || !size.width}
          onClick={() => void done()}
        >
          <Icon name="check" />
          اعمال برش
        </button>
      </div>
    </Dialog>
  );
}
export function Overlays() {
  const app = useApp(),
    input = useRef<HTMLInputElement>(null);
  return (
    <>
      {app.calendarOpen && <CalendarPicker />}
      {app.cropFile && (
        <Cropper file={app.cropFile} onOther={() => input.current?.click()} />
      )}
      <Dialog
        id="logoutWrap"
        open={app.logoutOpen}
        onClose={() => app.setLogoutOpen(false)}
        labelledBy="logoutTitle"
        className="modal small-modal"
        closeAttribute="data-close-logout"
      >
        <div className="modal-body logout-body">
          <div className="lo-ico">
            <Icon name="log-out" />
          </div>
          <h3 id="logoutTitle">خروج از حساب کاربری</h3>
          <p>آیا مطمئن هستید که می‌خواهید از حساب خود خارج شوید؟</p>
        </div>
        <div className="modal-foot">
          <button
            className="btn btn-ghost"
            data-close-logout=""
            onClick={() => app.setLogoutOpen(false)}
          >
            انصراف
          </button>
          <button
            className="btn btn-danger-solid"
            id="logoutYes"
            onClick={() => void app.signOut()}
          >
            بله، خارج می‌شوم
          </button>
        </div>
      </Dialog>
      <input
        ref={input}
        type="file"
        id="avatarInput"
        accept="image/jpeg,image/png"
        hidden
        onChange={(event) => {
          const f = event.target.files?.[0];
          event.target.value = "";
          if (!f) return;
          if (
            !(f.type
              ? OK_TYPES.includes(f.type)
              : /\.(jpe?g|png)$/i.test(f.name))
          ) {
            app.toast("فقط فایل JPG یا PNG مجاز است", "circle-alert", true);
            return;
          }
          if (f.size > MAX_FILE) {
            app.toast(
              "حجم تصویر نباید بیشتر از ۲ مگابایت باشد",
              "circle-alert",
              true,
            );
            return;
          }
          app.setCropFile(f);
        }}
      />
    </>
  );
}
