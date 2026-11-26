"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { request } from "@/lib/api";
import {CollectionPager} from "../collection-pager";
import {useCollection} from "@/lib/use-collection";
import type {Page} from "@/lib/pagination";
import {
  safeSiteNext,
  siteDate,
  siteNumber,
  type SiteContent,
  type SiteMedia,
  type SiteConfig,
} from "@/lib/public-site";
import { useApp } from "../app-provider";
import { Dialog } from "../dialog";
import { Icon } from "../icon";
import { ReferenceGate, type ProfileGate } from "./reference-gate";

export function SitePhoto({
  src,
  alt,
  priority = false,
}: {
  src: string;
  alt: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img
      src={src}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="site-photo-fallback" role="img" aria-label={alt}>
      <Icon name="user-round" />
    </span>
  );
}

const Actions = createContext<{
  register: (kind:string,target:string)=>()=>void;
  saved: Set<string>;
  save: (kind: string, target: string) => Promise<void>;
  notify: (message: string) => void;
  showGate: (gate: ProfileGate) => void;
}>({
  register:()=>()=>{},
  saved: new Set(),
  save: async () => {},
  notify: () => {},
  showGate: () => {},
});
export function useProfileGate() {
  return useContext(Actions).showGate;
}
export function SiteActionsProvider({
  children,
  config,
}: {
  children: ReactNode;
  config: SiteConfig | null;
}) {
  const app = useApp(),
    router = useRouter(),
    path = usePathname();
  const [saved, setSaved] = useState(new Set<string>()),
    [message, setMessage] = useState("");
  const generation = useRef(0),known=useRef(new Set<string>()),targets=useRef(new Map<string,{kind:string;target:string;count:number}>());
  const [targetRevision,setTargetRevision]=useState(0);
  const register=useCallback((kind:string,target:string)=>{
    const key=kind+':'+target,previous=targets.current.get(key);
    targets.current.set(key,{kind,target,count:(previous?.count||0)+1});setTargetRevision(n=>n+1);
    return ()=>{const value=targets.current.get(key);if(value&&value.count>1)value.count--;else targets.current.delete(key);setTargetRevision(n=>n+1)};
  },[]);
  const [gate, setGate] = useState<ProfileGate | null>(null);
  useEffect(() => {
    const id = ++generation.current;
    if (app.phase !== "ready") {
      known.current.clear();setSaved(new Set());
      return;
    }
    const timer=setTimeout(()=>{const visible=[...targets.current.values()];
    Promise.all(Array.from({length:Math.ceil(visible.length/100)},(_,i)=>request<{items:{kind:string;target:string;saved:boolean}[]}>("/site/bookmarks/status",{method:"POST",body:{targets:visible.slice(i*100,i*100+100).map(({kind,target})=>({kind,target}))}})))
      .then((data) => {
        if (generation.current === id) {
          known.current=new Set(data.flatMap(d=>d.items).map(x=>x.kind+':'+x.target));
          setSaved(new Set(data.flatMap(d=>d.items).filter(x=>x.saved).map((x) => x.kind + ":" + x.target)));
        }
      })
      .catch(() => {});},50);
    return () => {
      clearTimeout(timer);
      generation.current = id + 1;
    };
  }, [app.phase,app.me?.profileId,targetRevision]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 6000);
    return () => clearTimeout(t);
  }, [message]);
  const save = async (kind: string, target: string) => {
    if (app.phase !== "ready") {
      if (kind === "talent") {
        setGate({ need: "login", context: "ذخیره پروفایل‌ها" });
        return;
      }
      router.push("/login?next=" + encodeURIComponent(path));
      return;
    }
    const key = kind + ":" + target;
    let current=saved.has(key);
    if(!known.current.has(key)) {
      const state=await request<{items:{saved:boolean}[]}>("/site/bookmarks/status",{method:"POST",body:{targets:[{kind,target}]}});
      if(!state.items?.length)throw new Error('دریافت وضعیت ذخیره‌سازی ممکن نشد');
      current=state.items[0].saved;known.current.add(key);
    }
    generation.current++;
    const next=!current;
    const result = await request<{ saved: boolean }>("/site/bookmarks", {
      method: "PUT",
      body: { kind, target, saved: next },
    });
    setSaved((previous) => {
      const copy = new Set(previous);
      if (result.saved) copy.add(key);
      else copy.delete(key);
      return copy;
    });
    setMessage(
      result.saved ? "به ذخیره‌شده‌ها اضافه شد" : "از ذخیره‌شده‌ها حذف شد",
    );
  };
  return (
    <Actions.Provider
      value={{
        register,
        saved: app.phase === "ready" ? saved : new Set(),
        save,
        notify: setMessage,
        showGate: setGate,
      }}
    >
      {children}
      <ReferenceGate
        gate={gate}
        config={config}
        onClose={() => setGate(null)}
      />
      {message && (
        <div className="site-feedback" role="status">
          <Icon name="info" />
          <span>{message}</span>
          <button
            className="icon-btn"
            aria-label="بستن پیام"
            onClick={() => setMessage("")}
          >
            <Icon name="x" />
          </button>
        </div>
      )}
    </Actions.Provider>
  );
}
export function SaveButton({
  kind,
  target,
  name,
  full = false,
  label = "ذخیره",
  onLabel = "ذخیره شد",
  icon = "heart",
}: {
  kind: string;
  target: string | number;
  name: string;
  full?: boolean;
  label?: string;
  onLabel?: string;
  icon?: string;
}) {
  const { saved, save, notify,register } = useContext(Actions);
  useEffect(()=>register(kind,String(target)),[register,kind,target]);
  const [busy, setBusy] = useState(false);
  const active = saved.has(kind + ":" + target);
  return (
    <button
      type="button"
      className={
        full
          ? `btn btn-lg ${active ? "is-saved" : ""}`
          : `t-save ${active ? "on" : ""}`
      }
      aria-label={`${active ? onLabel : label} ${name}`}
      aria-pressed={active}
      disabled={busy}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (busy) return;
        setBusy(true);
        try {
          await save(kind, String(target));
        } catch (err) {
          notify(err instanceof Error ? err.message : "ذخیره ممکن نشد");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name={icon} />
      {full && (active ? onLabel : label)}
    </button>
  );
}
function useAuthenticatedAction() {
  const app = useApp(),
    router = useRouter(),
    path = usePathname();
  return {
    app,
    authenticate: () => {
      if (app.phase === "ready") return true;
      router.push("/login?next=" + encodeURIComponent(path));
      return false;
    },
  };
}

type InvitationCall = {
  id: number;
  title: string;
  status: string;
  daysLeft: number;
  projectId: number;
  projectName: string;
  image: string;
  projectCoverId?:number;
};
export function InviteButton({
  handle,
  name,
  label = "دعوت به فراخوان",
}: {
  handle: string;
  name: string;
  label?: string;
}) {
  const { app, authenticate } = useAuthenticatedAction(),
    { notify, showGate } = useContext(Actions);
  const [open, setOpen] = useState(false),
    [calls, setCalls] = useState<InvitationCall[] | null>(null),
    [selected, setSelected] = useState(0),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const allowed = app.entitlements.canManageProjects;
  const paging=useCollection<InvitationCall>('/calls?status=open&invitable=true',open&&allowed);
  const load=async()=>paging.refresh();
  useEffect(()=>{if(!open||!allowed)return;setError(paging.error);setCalls(paging.loading?null:(paging.data?.items||[]).map(c=>({...c,image:c.projectCoverId?'/api/v1/media/'+c.projectCoverId:'/site/img/hero.webp'})));if(paging.data)setSelected(paging.data.items[0]?.id||0)},[open,allowed,paging.data,paging.error,paging.loading]);
  return (
    <>
      <button
        className="btn btn-accent btn-lg"
        onClick={() => {
          if (app.phase !== "ready" || !allowed) {
            showGate({ need: "gold", context: `دعوت ${name} به فراخوان` });
            return;
          }
          if (!authenticate()) return;
          setOpen(true);
          paging.setPage(1);setMessage('');
        }}
      >
        <Icon name="send" />
        {label}
      </button>
      <Dialog
        id={`invite-${handle}`}
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        labelledBy={`invite-title-${handle}`}
        closeAttribute="data-close-invite"
      >
        <div className="modal-head">
          <div>
            <h3 id={`invite-title-${handle}`}>دعوت {name} به فراخوان</h3>
            <p>یکی از فراخوان‌های فعال خود را انتخاب کنید.</p>
          </div>
          <button
            className="icon-btn"
            aria-label="بستن"
            onClick={() => setOpen(false)}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body apply-step">
          {!allowed ? (
            <>
              <p>ثبت فراخوان و دعوت هنرمند به پلن طلایی فعال نیاز دارد.</p>
              <Link
                prefetch={false}
                className="btn btn-accent"
                href="/membership"
              >
                مقایسه پلن‌ها
              </Link>
            </>
          ) : (
            <>
              {error && <p role="alert">{error}</p>}
              {!calls && !error && (
                <p role="status">در حال دریافت فراخوان‌های شما…</p>
              )}
              {error && (
                <button className="btn" onClick={() => void load()}>
                  تلاش دوباره
                </button>
              )}
              {calls?.length === 0 && (
                <>
                  <p>هنوز فراخوان فعالی ندارید.</p>
                  <Link prefetch={false} href="/projects/new" className="btn">
                    ایجاد پروژه و فراخوان
                  </Link>
                </>
              )}
              {!!calls?.length && (
                <>
                  <div className="opt-list">
                    {calls.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        className={selected === c.id ? "on" : ""}
                        aria-pressed={selected === c.id}
                        onClick={() => setSelected(c.id)}
                      >
                        <img src={c.image} alt="" />
                        <span>
                          <b>{c.title}</b>
                          <small>
                            {c.projectName} · {siteNumber(c.daysLeft)} روز مانده
                          </small>
                        </span>
                      </button>
                    ))}
                  </div>
                  <CollectionPager data={paging.data} onPage={paging.setPage} busy={busy||paging.loading}/>
                  <div className="f-field">
                    <label htmlFor={`invite-message-${handle}`}>
                      پیام شما (اختیاری)
                    </label>
                    <textarea
                      id={`invite-message-${handle}`}
                      className="textarea"
                      maxLength={1000}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="سلام، از دیدن پروفایل شما خوشحال شدیم…"
                    />
                  </div>
                </>
              )}
            </>
          )}
        </div>
        {allowed && !!calls?.length && (
          <div className="modal-foot">
            <button className="btn btn-ghost" onClick={() => setOpen(false)}>
              انصراف
            </button>
            <button
              className="btn btn-accent"
              disabled={busy || !selected}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await request(`/calls/${selected}/invitations`, {
                    method: "POST",
                    body: { handle, message },
                  });
                  setOpen(false);
                  notify(`دعوت برای ${name} ثبت شد`);
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : "ارسال دعوت ممکن نشد",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Icon name="send" />
              {busy ? "در حال ارسال…" : "ارسال دعوت"}
            </button>
          </div>
        )}
      </Dialog>
    </>
  );
}

export function ContactButton({
  handle,
  shared,
}: {
  handle: string;
  shared: boolean;
}) {
  const { app, authenticate } = useAuthenticatedAction();
  const [open, setOpen] = useState(false),
    [contact, setContact] = useState<{ phone: string; email: string } | null>(
      null,
    ),
    [error, setError] = useState("");
  return (
    <>
      <button
        className="btn"
        onClick={async () => {
          if (!authenticate()) return;
          setOpen(true);
          setContact(null);
          setError("");
          if (!app.entitlements.canManageProjects || !shared) return;
          try {
            setContact(
              await request<{ phone: string; email: string }>(
                `/site/talents/${encodeURIComponent(handle)}/contact`,
              ),
            );
          } catch (err) {
            setError(
              err instanceof Error ? err.message : "دریافت اطلاعات ممکن نشد",
            );
          }
        }}
      >
        <Icon name="contact-round" />
        راه‌های ارتباطی
      </button>
      <Dialog
        id={`contact-${handle}`}
        open={open}
        onClose={() => setOpen(false)}
        labelledBy={`contact-title-${handle}`}
        closeAttribute="data-close-contact"
      >
        <div className="modal-head">
          <h3 id={`contact-title-${handle}`}>راه‌های ارتباطی</h3>
          <button
            className="icon-btn"
            aria-label="بستن"
            onClick={() => setOpen(false)}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">
          {!shared ? (
            <p>
              صاحب پروفایل اشتراک راه‌های ارتباطی را فعال نکرده است. می‌توانید
              از دعوت به فراخوان استفاده کنید.
            </p>
          ) : !app.entitlements.canManageProjects ? (
            <>
              <p>
                مشاهدهٔ راه‌های ارتباطی با رضایت صاحب پروفایل، به پلن طلایی فعال
                نیاز دارد.
              </p>
              <Link prefetch={false} href="/membership" className="btn">
                مقایسه پلن‌ها
              </Link>
            </>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : contact ? (
            <div className="contact-links">
              {contact.phone && (
                <a className="btn" dir="ltr" href={`tel:${contact.phone}`}>
                  <Icon name="smartphone" />
                  {contact.phone}
                </a>
              )}
              {contact.email && (
                <a className="btn" dir="ltr" href={`mailto:${contact.email}`}>
                  <Icon name="mail" />
                  {contact.email}
                </a>
              )}
            </div>
          ) : (
            <p role="status">در حال بررسی دسترسی…</p>
          )}
        </div>
      </Dialog>
    </>
  );
}

export function ShareButton({ title }: { title: string }) {
  const { notify } = useContext(Actions);
  return (
    <button
      className="icon-btn site-share"
      aria-label="اشتراک‌گذاری"
      onClick={async () => {
        try {
          if (navigator.share)
            await navigator.share({ title, url: location.href });
          else {
            await navigator.clipboard.writeText(location.href);
            notify("لینک کپی شد");
          }
        } catch (err) {
          if (!(err instanceof DOMException && err.name === "AbortError"))
            notify("اشتراک‌گذاری ممکن نشد؛ آدرس صفحه را کپی کنید");
        }
      }}
    >
      <Icon name="share-2" />
    </button>
  );
}

export function SiteGallery({
  media,
  unboxed = false,
}: {
  media: SiteMedia[];
  unboxed?: boolean;
}) {
  const images = media.filter((m) => m.type.startsWith("image/")),
    videos = media.filter((m) => m.type.startsWith("video/")),
    audio = media.filter((m) => m.type.startsWith("audio/"));
  const [index, setIndex] = useState<number | null>(null);
  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        setIndex((i) =>
          i === null
            ? null
            : (i + (e.key === "ArrowLeft" ? 1 : -1) + images.length) %
              images.length,
        );
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, images.length]);
  return (
    <>
      {!!images.length && (
        <section className={unboxed ? undefined : "card box pf-gallery"}>
          {!unboxed && (
            <h3>
              <Icon name="images" />
              گالری تصاویر
              <span className="right">{siteNumber(images.length)} تصویر</span>
            </h3>
          )}
          <div className="gal">
            {images.map((m, i) => (
              <button
                key={m.id}
                className="site-gallery-photo"
                aria-label={`نمایش تصویر ${siteNumber(i + 1)}`}
                onClick={() => setIndex(i)}
              >
                <img src={m.url} alt={m.name} loading="lazy" />
              </button>
            ))}
          </div>
        </section>
      )}
      {videos.map((m) => (
        <section className="card box" key={m.id}>
          <h3>
            <Icon name="clapperboard" />
            {m.name}
          </h3>
          <video
            className="site-player"
            controls
            preload="metadata"
            src={m.url}
          />
        </section>
      ))}
      {audio.map((m) => (
        <section className="card box" key={m.id}>
          <h3>
            <Icon name="audio-lines" />
            {m.name}
          </h3>
          <audio className="site-player" controls preload="none" src={m.url} />
        </section>
      ))}
      <Dialog
        id="public-gallery"
        open={index !== null}
        onClose={() => setIndex(null)}
        labelledBy="public-gallery-title"
        className="modal wide site-lightbox"
        closeAttribute="data-close-lightbox"
      >
        <div className="modal-head">
          <h3 id="public-gallery-title">
            تصویر {siteNumber((index ?? 0) + 1)} از {siteNumber(images.length)}
          </h3>
          <button
            className="icon-btn"
            aria-label="بستن تصویر"
            onClick={() => setIndex(null)}
          >
            <Icon name="x" />
          </button>
        </div>
        {index !== null && images[index] && (
          <img src={images[index].url} alt={images[index].name} />
        )}
        <div className="modal-foot">
          <button
            className="btn"
            aria-label="تصویر قبلی"
            onClick={() =>
              setIndex((i) =>
                i === null ? null : (i - 1 + images.length) % images.length,
              )
            }
          >
            <Icon name="chevron-right" />
            قبلی
          </button>
          <button
            className="btn"
            aria-label="تصویر بعدی"
            onClick={() =>
              setIndex((i) => (i === null ? null : (i + 1) % images.length))
            }
          >
            بعدی
            <Icon name="chevron-left" />
          </button>
        </div>
      </Dialog>
    </>
  );
}

export function CallCountdown({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const initial = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(initial);
      clearInterval(id);
    };
  }, []);
  const seconds =
    now === null
      ? null
      : Math.max(0, Math.floor((Date.parse(endsAt) - now) / 1000));
  return (
    <div
      className="site-countdown"
      role="timer"
      aria-label="زمان باقی‌مانده فراخوان"
    >
      {seconds === null ? (
        <span>مهلت: {siteDate(endsAt)}</span>
      ) : seconds === 0 ? (
        <b>مهلت فراخوان تمام شده است</b>
      ) : (
        <>
          {[
            [Math.floor(seconds / 86400), "روز"],
            [Math.floor(seconds / 3600) % 24, "ساعت"],
            [Math.floor(seconds / 60) % 60, "دقیقه"],
            [seconds % 60, "ثانیه"],
          ].map(([n, label]) => (
            <span key={label}>
              <b>{siteNumber(Number(n))}</b>
              <small>{label}</small>
            </span>
          ))}
        </>
      )}
    </div>
  );
}

export function RegisterWorkshop({
  event,
  paymentAvailable,
}: {
  event: SiteContent;
  paymentAvailable: boolean;
}) {
  const { authenticate } = useAuthenticatedAction();
  const router = useRouter();
  const [open, setOpen] = useState(false),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [registered, setRegistered] = useState(false),
    [error, setError] = useState("");
  const ended = !event.registrationOpen,
    full = event.capacity > 0 && event.availableSeats === 0,
    paid = event.price > 0;
  return (
    <>
      <button
        className="btn btn-accent btn-lg"
        disabled={ended || full || (paid && !paymentAvailable)}
        onClick={() => {
          if (authenticate()) setOpen(true);
        }}
      >
        {ended
          ? "مهلت ثبت‌نام تمام شده"
          : full
            ? "ظرفیت تکمیل است"
            : paid && !paymentAvailable
              ? "ثبت‌نام پولی فعلاً غیرفعال است"
              : "ثبت‌نام در رویداد"}
      </button>
      <Dialog
        id={`register-${event.id}`}
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        labelledBy="register-title"
        closeAttribute="data-close-registration"
      >
        <div className="modal-head">
          <h3 id="register-title">{event.title}</h3>
          <button
            className="icon-btn"
            aria-label="بستن"
            onClick={() => setOpen(false)}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">
          {registered ? (
            <p role="status">
              ثبت‌نام شما با موفقیت روی سرور ثبت شد. اطلاعات آن در بخش رویدادهای
              من در دسترس است.
            </p>
          ) : (
            <>
              <p>
                {siteDate(event.startsAt)} · {event.data.city}
              </p>
              <label className="site-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                زمان و شرایط رویداد را مطالعه کرده‌ام و ثبت‌نام را تأیید می‌کنم.
              </label>
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </div>
        {!registered && (
          <div className="modal-foot">
            <button
              className="btn btn-accent"
              disabled={busy || !consent}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await request(
                    `/site/workshops/${encodeURIComponent(event.id)}/register`,
                    { method: "POST", body: { consent } },
                  );
                  setRegistered(true);
                  router.refresh();
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : "ثبت‌نام ممکن نشد",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "در حال ثبت…" : "تأیید ثبت‌نام رایگان"}
            </button>
          </div>
        )}
      </Dialog>
    </>
  );
}

export function SupportForm({
  topic = "contact",
  target = "",
}: {
  topic?: "contact" | "support" | "report";
  target?: string;
}) {
  const app = useApp();
  const [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [message, setMessage] = useState(""),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [receipt, setReceipt] = useState(0);
  const honey = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (app.phase === "ready") {
        setName((p) => p || `${app.account.first} ${app.account.last}`.trim());
        setEmail((p) => p || app.account.email);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [app.phase, app.account.first, app.account.last, app.account.email]);
  return (
    <form
      className="site-support-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          const result = await request<{ id: number }>("/public/support", {
            method: "POST",
            body: {
              name,
              email,
              message,
              topic,
              target,
              consent,
              website: honey.current?.value || "",
            },
          });
          setReceipt(result.id);
          setMessage("");
          setConsent(false);
        } catch (err) {
          setError(err instanceof Error ? err.message : "ثبت پیام ممکن نشد");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="f-field">
        <label htmlFor="support-name">نام و نام خانوادگی</label>
        <input
          id="support-name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          minLength={2}
          maxLength={160}
        />
      </div>
      <div className="f-field">
        <label htmlFor="support-email">ایمیل برای پیگیری</label>
        <input
          id="support-email"
          className="input"
          type="email"
          dir="ltr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          maxLength={254}
        />
      </div>
      <div className="f-field">
        <label htmlFor="support-message">پیام شما</label>
        <textarea
          id="support-message"
          className="textarea"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          minLength={10}
          maxLength={4000}
          required
        />
      </div>
      <div className="site-honeypot" aria-hidden="true">
        <label>
          وب‌سایت
          <input ref={honey} tabIndex={-1} autoComplete="off" name="website" />
        </label>
      </div>
      <label className="site-consent">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          required
        />
        با ذخیره اطلاعات این فرم برای پاسخ‌گویی به پیام موافقم.
      </label>
      {error && <p role="alert">{error}</p>}
      {receipt > 0 && (
        <p className="site-form-success" role="status">
          پیام ثبت شد. شماره پیگیری: {siteNumber(receipt)}
        </p>
      )}
      <button className="btn btn-accent" disabled={busy}>
        {busy ? "در حال ثبت…" : "ثبت و ارسال پیام"}
        <Icon name="send" />
      </button>
    </form>
  );
}

export function LoginRedirect() {
  const app = useApp(),
    router = useRouter();
  useEffect(() => {
    if (app.phase !== "ready") return;
    const next = new URLSearchParams(location.search).get("next");
    router.replace(safeSiteNext(next));
  }, [app.phase, router]);
  return null;
}
