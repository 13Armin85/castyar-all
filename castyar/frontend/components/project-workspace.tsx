"use client";
import {useCollection} from "@/lib/use-collection";
import {CollectionPager} from "./collection-pager";
import type {Page} from "@/lib/pagination";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { request, upload } from "@/lib/api";
import { fa, toEn } from "@/lib/content";
import {
  emptyProject,
  emptyCasting,
  projectBody,
  castingBody,
  type ProjectConfig,
  type Project,
  type ProjectData,
  type CastingCall,
  type CastingData,
  type Applicant,
  type SubmissionRule,
  type Role,
} from "@/lib/projects";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { Dialog } from "./dialog";
import { ExpiredBanner } from "./expired-banner";
import { DashboardPage } from "./dashboard-page";
import { ProjectDatePicker, parseProjectDate } from "./project-date-picker";
import locations from "@/public/data/iran/locations.json";

const date = (v: string) =>
  new Date(v).toLocaleString("fa-IR", {
    timeZone: "Asia/Tehran",
    dateStyle: "medium",
    timeStyle: "short",
  });
const stagger = (i: number) => ({ "--i": i }) as CSSProperties;
function CollectionStatus({paging}:{paging:{data:Page<unknown>|null;loading:boolean;error:string;refresh:()=>void;setPage:(page:number)=>void}}) {
 return <>{paging.loading&&<p role="status">در حال دریافت…</p>}{paging.error&&<p role="alert">{paging.error}<button className="btn" onClick={paging.refresh}>تلاش دوباره</button></p>}<CollectionPager data={paging.data} onPage={paging.setPage} busy={paging.loading}/></>;
}
const PW = [
  ["نوع پروژه", "دسته اصلی را انتخاب کنید"],
  ["حالت پروژه", "شخصی یا گروه هنری خودتان"],
  ["معرفی پروژه", "نام، خلاصه و جزئیات"],
  ["بازبینی و ثبت", "مرور نهایی"],
];
const CW = [
  ["پروژه", "فراخوان برای کدام پروژه"],
  ["انتخاب نقش", "از لیست کستینگ"],
  ["توضیح نقش", "ویژگی‌ها و شرایط"],
  ["ارسالی متقاضی", "ویدیو، صوت، متن…"],
  ["انتشار", "مهلت و ظرفیت"],
  ["پیش‌نمایش", "نمای متقاضی"],
];
const performer = [
  "actor",
  "voice",
  "model",
  "dancer",
  "singer",
  "stunt",
  "host",
];
function Heading({
  icon,
  eyebrow,
  title,
  lead,
  children,
}: {
  icon: string;
  eyebrow: string;
  title: string;
  lead: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <div className="eyebrow">
          <Icon name={icon} />
          {eyebrow}
        </div>
        <h1 className="split-text">
          {title.split(" ").map((w, i) => (
            <span className="w" key={i} style={{ "--w": i } as CSSProperties}>
              {w}{" "}
            </span>
          ))}
        </h1>
        <p>{lead}</p>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
function Empty({
  icon,
  title,
  text,
  children,
}: {
  icon: string;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="card empty rise">
      <div className="e-ico">
        <Icon name={icon} />
      </div>
      <b>{title}</b>
      <p>{text}</p>
      {children}
    </div>
  );
}
function Field({
  label,
  children,
  full = false,
}: {
  label: string;
  children: ReactNode;
  full?: boolean;
}) {
  return (
    <label className={`field${full ? " full" : ""}`}>
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}
function Seg({
  values,
  value,
  onChange,
}: {
  values: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="seg-ctl">
      {values.map((v) => (
        <button
          type="button"
          key={v}
          className={value === v ? "on" : ""}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
function Steps({
  steps,
  current,
  children,
  onBack,
  onNext,
  busy,
  valid,
  submit,
}: {
  steps: string[][];
  current: number;
  children: ReactNode;
  onBack: () => void;
  onNext: () => void;
  busy: boolean;
  valid: boolean;
  submit: string;
}) {
  return (
    <div className="wizard">
      <aside className="card steps rise">
        {steps.map(([title, desc], i) => (
          <div
            key={title}
            className={`step ${i < current ? "done" : i === current ? "cur" : ""}`}
          >
            <span className="n">
              {i < current ? <Icon name="check" /> : fa(i + 1)}
            </span>
            <div>
              <b>{title}</b>
              <small>{desc}</small>
            </div>
          </div>
        ))}
      </aside>
      <section className="card wz-panel rise" style={stagger(1)}>
        <div className="wz-progress">
          <i style={{ width: `${((current + 1) / steps.length) * 100}%` }} />
        </div>
        <div className="wz-body enter" key={current}>
          {children}
        </div>
        <div className="wz-foot">
          <button className="btn btn-ghost" disabled={busy} onClick={onBack}>
            <Icon name="arrow-right" />
            {current ? "مرحله قبل" : "انصراف"}
          </button>
          <span className="grow" />
          <span className="note">
            مرحله {fa(current + 1)} از {fa(steps.length)}
          </span>
          <button
            data-workspace-next
            className="btn btn-accent"
            disabled={busy || !valid}
            onClick={onNext}
          >
            {busy
              ? "در حال ذخیره…"
              : current === steps.length - 1
                ? submit
                : "ادامه"}
            <Icon
              name={current === steps.length - 1 ? "check" : "arrow-left"}
            />
          </button>
        </div>
      </section>
    </div>
  );
}
function Success({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <section className="card wz-panel">
      <div className="success">
        <div className="ring">
          <Icon name="check" />
        </div>
        <h2>{title}</h2>
        <p>{text}</p>
        <div className="actions">{children}</div>
      </div>
    </section>
  );
}
export function ProjectWorkspace() {
  const app = useApp(),
    pathname = usePathname(),
    router = useRouter();
  const [config, setConfig] = useState<ProjectConfig | null>(null),
    [projects, setProjects] = useState<Project[]>([]),
    [calls, setCalls] = useState<CastingCall[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0);
  const routeSearch=useSearchParams(),routeQuery=routeSearch.toString();
  const report=app.report;
  const fetchWorkspace=useCallback(async()=>{
    const [section,sub]=pathname.slice(1).split('/');let ps:Project[]=[],cs:CastingCall[]=[];
    if(section==='projects'&&/^\d+$/.test(sub||''))ps=[await request<Project>('/projects/'+sub)];
    else if(section==='calls'&&/^\d+$/.test(sub||'')){const call=await request<CastingCall>('/calls/'+sub);cs=[call];ps=[await request<Project>('/projects/'+call.projectId)]}
    else if(section==='calls'&&sub==='new'){const pid=new URLSearchParams(routeQuery).get('project');if(pid&&/^\d+$/.test(pid))ps=[await request<Project>('/projects/'+pid)]}
    return {ps,cs};
  },[pathname,routeQuery]);
  const refresh=useCallback(async()=>{const {ps,cs}=await fetchWorkspace();setProjects(ps);setCalls(cs)},[fetchWorkspace]);
  useEffect(()=>{
    if(app.phase!=='ready'||!app.entitlements.canManageProjects)return;let active=true;setLoading(true);
    Promise.all([request<ProjectConfig>('/projects/config'),fetchWorkspace()]).then(([cfg,{ps,cs}])=>{if(active){setConfig(cfg);setProjects(ps);setCalls(cs);setError('');setLoading(false)}}).catch(e=>{if(active){setError(e.message);setLoading(false)}});
    return ()=>{active=false};
  },[app.phase,app.entitlements.canManageProjects,revision,fetchWorkspace]);
  if (app.me?.plan === "expired")
    return (
      <div className="page">
        <ExpiredBanner extra="پروژه‌ها و فراخوان‌های شما تا تمدید پلن مخفی هستند؛ اطلاعات قبلی حفظ شده است." />
      </div>
    );
  if (!app.entitlements.canManageProjects) return <DashboardPage />;
  if (error)
    return (
      <div className="page">
        <p role="alert">{error}</p>
        <button
          className="btn"
          onClick={() => {
            setLoading(true);
            setRevision((v) => v + 1);
          }}
        >
          تلاش دوباره
        </button>
      </div>
    );
  if (loading || !config)
    return (
      <div className="page" role="status">
        در حال دریافت پروژه‌ها و فراخوان‌ها…
      </div>
    );
  const [section, sub, action] = pathname.slice(1).split("/"),
    project = projects.find((p) => p.id === Number(sub)),
    call = calls.find((c) => c.id === Number(sub));
  const shared = { config, projects, calls, refresh, report };
  return (
    <div className="page project-workspace" key={pathname}>
      {section === "projects" && (sub === "new" || action === "edit") ? (
        <ProjectWizard {...shared} existing={project} />
      ) : section === "calls" && (sub === "new" || action === "edit") ? (
        <CallWizard {...shared} existing={call} />
      ) : section === "projects" && project ? (
        <ProjectDetail {...shared} project={project} />
      ) : section === "calls" && call ? (
        <CallReview {...shared} call={call} />
      ) : sub ? (
        <Empty
          icon="search-x"
          title="موردی پیدا نشد"
          text="این مورد وجود ندارد یا متعلق به حساب شما نیست."
        >
          <button className="btn" onClick={() => router.push("/" + section)}>
            بازگشت
          </button>
        </Empty>
      ) : section === "calls" ? (
        <CallsList {...shared} />
      ) : (
        <ProjectsList {...shared} />
      )}
    </div>
  );
}
interface Shared {
  config: ProjectConfig;
  projects: Project[];
  calls: CastingCall[];
  refresh: () => Promise<void>;
  report: (e: unknown) => void;
}
function cover(p: ProjectData, cfg: ProjectConfig) {
  return p.coverId
    ? `/api/v1/media/${p.coverId}`
    : "/" +
        (cfg.types.find((t) => t.id === p.type)?.img ||
          "images/jobs/call-01.webp");
}
function Chip({ status, config }: { status: string; config: ProjectConfig }) {
  const st = config.statuses[status];
  return (
    <span className={`chip ${st?.chip || ""}`}>{st?.title || status}</span>
  );
}
function ProjectsList({ config }: Shared) {
  const [filter, setFilter] = useState("all");
  const paging=useCollection<Project>('/projects?status='+filter),projects=paging.data?.items||[];
  return (
    <>
      <Heading
        icon="clapperboard"
        eyebrow="پروژه‌ها"
        title="پروژه‌های شما"
        lead="هر پروژه ظرفی برای فراخوان‌هاست. ابتدا پروژه را تعریف کنید، سپس برای هر نقش یا نیاز، فراخوان جداگانه بسازید."
      >
        <Link className="btn btn-accent" href="/projects/new">
          <Icon name="plus" />
          پروژه جدید
        </Link>
      </Heading>
      <div className="toolbar">
        <div className="tabs">
          {[
            ["all", "همه"],
            ["active", "فعال"],
            ["draft", "پیش‌نویس"],
            ["archived", "بایگانی"],
          ].map(([v, l]) => (
            <button
              key={v}
              className={filter === v ? "on" : ""}
              onClick={() => setFilter(v)}
            >
              {l}
              <small>
                {fa(
                  paging.data?.counts?.[v] || 0,
                )}
              </small>
            </button>
          ))}
        </div>
      </div>
      <div className="grid g-3">
        {projects.map((p, i) => (
            <Link
              href={`/projects/${p.id}`}
              className="card p-card rise"
              style={stagger(i)}
              key={p.id}
            >
              <div className="p-cover">
                <img src={cover(p, config)} alt="" />
                <span className="chip">
                  <Icon
                    name={
                      config.types.find((t) => t.id === p.type)?.icon ||
                      "clapperboard"
                    }
                  />
                  {config.types.find((t) => t.id === p.type)?.title}
                </span>
              </div>
              <div className="p-body">
                <h3>{p.name}</h3>
                <p>{p.summary}</p>
                <div className="p-foot">
                  <span>
                    <Icon name="megaphone" />
                    {fa(p.callCount)} فراخوان
                  </span>
                  <span>
                    <Icon name="inbox" />
                    {fa(p.applicationCount)} درخواست
                  </span>
                  <span style={{ marginInlineStart: "auto" }}>
                    <Icon name="map-pin" />
                    {p.city}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        <Link className="p-new rise" href="/projects/new">
          <div>
            <div className="plus" style={{ margin: "0 auto 12px" }}>
              <Icon name="plus" />
            </div>
            <b>پروژه تازه</b>
            <p>کستینگ، مسابقه، آموزش و…</p>
          </div>
        </Link>
      </div>
      <CollectionStatus paging={paging}/>
    </>
  );
}
function CallRow({
  call: c,
  config,
  projects,
}: {
  call: CastingCall;
  config: ProjectConfig;
  projects: Project[];
}) {
  const role = config.roleGroups
    .flatMap((g) => g.roles)
    .find((r) => r.id === c.role);
  return (
    <Link href={`/calls/${c.id}`} className="call-row rise">
      <span className="c-ico">
        <Icon name={role?.icon || "megaphone"} />
      </span>
      <div>
        <h4>{c.title}</h4>
        <small>
          {projects.find((p) => p.id === c.projectId)?.name} · {role?.title}
        </small>
      </div>
      <div className="hide-md">
        <small>ارسالی‌ها</small>
        <div className="media-reqs">
          {Object.entries(c.subs)
            .filter(([, v]) => v.on)
            .map(([k]) => (
              <span key={k} title={config.submissionTypes[k]?.title}>
                <Icon name={config.submissionTypes[k]?.icon || "file"} />
              </span>
            ))}
        </div>
      </div>
      <div className="hide-sm">
        <small>درخواست‌ها</small>
        <b className="num">{fa(c.applicationCount)}</b>
      </div>
      <div className="hide-md">
        <small>مهلت</small>
        <b>
          {c.status === "open" && c.daysLeft > 0
            ? fa(c.daysLeft) + " روز مانده"
            : "پایان یافته"}
        </b>
      </div>
      <span
        className={`chip ${c.status === "open" && c.daysLeft > 0 ? "green live" : ""}`}
      >
        <span className="dot" />
        {c.status === "open" && c.daysLeft > 0 ? "باز" : "بسته"}
      </span>
    </Link>
  );
}
function CallsList({ config, projects }: Shared) {
  const [filter,setFilter]=useState("all"),paging=useCollection<CastingCall>('/calls?status='+filter),list=paging.data?.items||[];
  return (
    <>
      <Heading
        icon="megaphone"
        eyebrow="فراخوان‌ها"
        title="فراخوان‌ها و نقش‌ها"
        lead="هر فراخوان یک نقش یا نیاز مشخص در یک پروژه است، با شرایط و فایل‌هایی که متقاضی باید ارسال کند."
      >
        <Link href="/calls/new" className="btn btn-accent">
          <Icon name="plus" />
          فراخوان جدید
        </Link>
      </Heading>
      <div className="toolbar">
        <div className="tabs">
          {[
            ["all", "همه"],
            ["open", "باز"],
            ["closed", "بسته"],
            ["draft", "پیش‌نویس"],
          ].map(([k, t]) => (
            <button
              className={filter === k ? "on" : ""}
              key={k}
              onClick={() => setFilter(k)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      {list.length ? (
        <div className="card">
          {list.map((c) => (
            <CallRow key={c.id} call={c} config={config} projects={projects} />
          ))}
        </div>
      ) : (
        <Empty
          icon="megaphone"
          title="فراخوانی ندارید"
          text="برای یک نقش یا نیاز پروژه، فراخوان تازه بسازید."
        />
      )}
      <CollectionStatus paging={paging}/>
    </>
  );
}
function ProjectDetail({
  project: p,
  config,
  projects,
  calls,
}: Shared & { project: Project }) {
  const paging=useCollection<CastingCall>('/calls?project='+p.id),list=paging.data?.items||[],t=config.types.find(t=>t.id===p.type);
  return (
    <>
      <section className="call-hero rise">
        <img src={cover(p, config)} alt="" />
        <div className="eyebrow">
          <Icon name={t?.icon || "clapperboard"} />
          {t?.title}
        </div>
        <h1>{p.name}</h1>
        <p>{p.summary}</p>
        <div className="chips">
          {[
            p.ownerName,
            p.genre,
            [p.province, p.city].filter(Boolean).join("، "),
            p.start && `شروع: ${fa(p.start)}`,
            p.end && `پایان: ${fa(p.end)}`,
          ]
            .filter(Boolean)
            .map((s) => (
              <span className="chip" key={s}>
                {s}
              </span>
            ))}
        </div>
        <div className="actions">
          {p.type === "casting" && p.status === "active" && (
            <Link
              href={`/calls/new?project=${p.id}`}
              className="btn btn-accent"
            >
              <Icon name="plus" />
              فراخوان جدید برای این پروژه
            </Link>
          )}
          <Link href={`/projects/${p.id}/edit`} className="btn">
            <Icon name="pencil" />
            ویرایش پروژه
          </Link>
        </div>
      </section>
      {p.desc && (
        <section className="card panel-box">
          <p style={{ whiteSpace: "pre-wrap" }}>{p.desc}</p>
        </section>
      )}
      <div className="page-head">
        <h2>فراخوان‌های این پروژه</h2>
      </div>
      {list.length ? (
        <div className="card">
          {list.map((c) => (
            <CallRow key={c.id} call={c} config={config} projects={projects} />
          ))}
        </div>
      ) : (
        <Empty
          icon="megaphone"
          title="هنوز فراخوانی ندارد"
          text={
            p.status === "active"
              ? "اولین نقش یا نیاز این پروژه را تعریف کنید تا متقاضیان بتوانند درخواست بفرستند."
              : "برای ساخت فراخوان، ابتدا پروژه را فعال کنید."
          }
        />
      )}
      <CollectionStatus paging={paging}/>
    </>
  );
}
function ProjectWizard({
  config,
  existing,
  refresh,
  report,
}: Shared & { existing?: Project }) {
  const app = useApp(),
    router = useRouter(),
    [p, setP] = useState<ProjectData>(() => ({
      ...(existing ? projectBody(existing) : emptyProject()),
      province:
        existing?.province ||
        locations.find((l) => l.cities.includes(existing?.city || ""))?.name ||
        "",
      owner: existing?.owner === "group" ? "group" : "personal",
      ownerName:
        existing?.owner === "group"
          ? existing.ownerName
          : `${app.account.first} ${app.account.last}`.trim(),
    })),
    [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(0),
    [error, setError] = useState("");
  const [group, setGroup] = useState<{ name: string } | null>(null);
  const [groupState, setGroupState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [groupAttempt, setGroupAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    request<{ name: string } | null>("/groups")
      .then((result) => {
        if (!active) return;
        setGroup(result);
        setGroupState("ready");
        setP((previous) =>
          previous.owner === "group"
            ? { ...previous, ownerName: result?.name || "" }
            : previous,
        );
      })
      .catch(() => {
        if (active) setGroupState("error");
      });
    return () => {
      active = false;
    };
  }, [groupAttempt]);
  const personalName = `${app.account.first} ${app.account.last}`.trim();
  const selectedOwnerName =
    p.owner === "group" ? group?.name || "" : personalName;
  const ownerReady =
    p.owner === "personal"
      ? !!personalName
      : p.owner === "group" && groupState === "ready" && !!group?.name;
  const patch = (v: Partial<ProjectData>) => setP((old) => ({ ...old, ...v }));
  const province = locations.find((l) => l.name === p.province);
  const datesValid =
    (!p.start || !!parseProjectDate(p.start)) &&
    (!p.end || !!parseProjectDate(p.end)) &&
    (!p.start || !p.end || toEn(p.end) >= toEn(p.start));
  const input = (
    key: keyof ProjectData,
    label: string,
    full = false,
    placeholder = "",
  ) => (
    <Field label={label} full={full}>
      <input
        className="input"
        data-f={key}
        value={String(p[key])}
        maxLength={key === "name" ? 160 : 200}
        placeholder={placeholder}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    </Field>
  );
  const attachment = async (
    file: File | undefined,
    key: "coverId" | "documentId",
  ) => {
    if (!file) return;
    setBusy(true);
    try {
      const m = await upload(file, "catalog");
      patch({ [key]: m.id });
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  };
  const next = async () => {
    if (step < 3) {
      setStep((s) => s + 1);
      return;
    }
    if (!ownerReady) {
      setError(
        "مالک پروژه را انتخاب کنید؛ برای ثبت به نام گروه، گروه هنری ثبت‌شده لازم است.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await request<{ id: number }>(
        existing ? `/projects/${existing.id}` : "/projects",
        {
          method: existing ? "PUT" : "POST",
          body: {
            data: projectBody({ ...p, ownerName: selectedOwnerName }),
            version: existing?.version || 0,
          },
        },
      );
      await refresh();
      setSaved(result.id);
      app.refreshNotices();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ثبت پروژه ممکن نشد");
      report(e);
    } finally {
      setBusy(false);
    }
  };
  if (saved)
    return (
      <Success
        title={`پروژه «${p.name}» ذخیره شد`}
        text={
          p.status === "active"
            ? "قدم بعدی: برای این پروژه فراخوان بسازید؛ نقش را انتخاب کنید و نیازمندی‌ها را مشخص کنید."
            : "برای ساخت فراخوان، ابتدا پروژه را فعال کنید."
        }
      >
        {p.type === "casting" && p.status === "active" && (
          <Link className="btn btn-accent" href={`/calls/new?project=${saved}`}>
            ساخت فراخوان
          </Link>
        )}
        <Link className="btn" href={`/projects/${saved}`}>
          مشاهده پروژه
        </Link>
      </Success>
    );
  const valid =
    step === 0
      ? p.type === "casting"
      : step === 1
        ? ownerReady
        : step === 2
          ? p.name.trim().length > 1 &&
            p.summary.trim().length > 5 &&
            !!province?.cities.includes(p.city) &&
            !!p.genre &&
            datesValid
          : ownerReady;
  return (
    <>
      <Heading
        icon="sparkles"
        eyebrow="ساخت پروژه"
        title={existing ? "ویرایش پروژه" : "یک پروژه تازه بسازید"}
        lead="پروژه را یک بار تعریف کنید؛ سپس می‌توانید برای آن هر تعداد فراخوان بسازید."
      />
      {error && <p role="alert">{error}</p>}
      <Steps
        steps={PW}
        current={step}
        busy={busy}
        valid={valid}
        onBack={() => (step ? setStep((s) => s - 1) : router.push("/projects"))}
        onNext={() => void next()}
        submit="ثبت پروژه"
      >
        {step === 0 && (
          <>
            <h2>این پروژه برای چیست؟</h2>
            <p className="lead">
              دسته پروژه مشخص می‌کند فراخوان‌ها چه ساختاری داشته باشند و
              متقاضیان چه چیزی ارسال کنند.
            </p>
            <div className="types">
              {config.types.map((t, i) => (
                <button
                  key={t.id}
                  data-type={t.id}
                  className={`type rise ${p.type === t.id ? "sel" : ""}`}
                  style={stagger(i)}
                  disabled={t.id !== "casting"}
                  onClick={() => t.id === "casting" && patch({ type: t.id })}
                >
                  <img src={"/" + t.img} alt="" />
                  {!t.active && (
                    <span className="chip soon">فراخوان به‌زودی</span>
                  )}
                  <span className="check">
                    <Icon name="check" />
                  </span>
                  <div className="t-body">
                    <b>
                      <Icon name={t.icon} />
                      {t.title}
                    </b>
                    <small>{t.desc}</small>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
        {step === 1 && (
          <>
            <h2>مالک پروژه</h2>
            <p className="lead">
              پروژه را به نام خودتان یا گروه هنری ثبت‌شده خود ایجاد کنید.
            </p>
            <div
              className="opts project-owner-options"
              role="group"
              aria-label="حالت پروژه"
            >
              <label className={`opt ${p.owner === "personal" ? "sel" : ""}`}>
                <input
                  type="radio"
                  name="project-owner"
                  value="personal"
                  data-owner="personal"
                  checked={p.owner === "personal"}
                  onChange={() =>
                    patch({ owner: "personal", ownerName: personalName })
                  }
                  style={{
                    accentColor: "var(--accent)",
                    width: 18,
                    height: 18,
                  }}
                />
                <small>کاربر کست‌یار</small>
                <b aria-label="نام و نام خانوادگی">{personalName}</b>
                {app.me?.handle && (
                  <small aria-label="یوزرنیم حساب">
                    <bdi dir="ltr">@{app.me.handle}</bdi>
                  </small>
                )}
              </label>
              <label
                className={`opt ${p.owner === "group" ? "sel" : ""}`}
                style={{
                  opacity: groupState !== "ready" || !group?.name ? 0.5 : 1,
                }}
              >
                <input
                  type="radio"
                  name="project-owner"
                  value="group"
                  data-owner="group"
                  checked={p.owner === "group"}
                  disabled={groupState !== "ready" || !group?.name}
                  onChange={() =>
                    patch({ owner: "group", ownerName: group?.name || "" })
                  }
                  style={{
                    accentColor: "var(--accent)",
                    width: 18,
                    height: 18,
                  }}
                />
                <b>{group?.name || "گروه هنری"}</b>
                <small>
                  {groupState === "loading"
                    ? "در حال بررسی گروه هنری…"
                    : groupState === "error"
                      ? "دریافت اطلاعات گروه ممکن نشد"
                      : group?.name
                        ? "ثبت به نام گروه هنری من"
                        : "هنوز گروه هنری ثبت نکرده‌اید"}
                </small>
              </label>
            </div>
            {groupState === "error" && (
              <p role="status">
                دریافت اطلاعات گروه ممکن نشد. ثبت شخصی همچنان در دسترس است.{" "}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setGroupState("loading");
                    setGroupAttempt((n) => n + 1);
                  }}
                >
                  تلاش دوباره
                </button>
              </p>
            )}
            {groupState === "ready" && !group && (
              <p className="hint">
                برای ثبت پروژه به نام گروه، ابتدا{" "}
                <Link href="/groups">گروه هنری خود را ثبت کنید</Link>.
              </p>
            )}
          </>
        )}
        {step === 2 && (
          <>
            <h2>پروژه را معرفی کنید</h2>
            <p className="lead">
              این اطلاعات در صفحه فراخوان‌های این پروژه نمایش داده می‌شود.
            </p>
            <div className="form">
              {input("name", "نام پروژه *", false, "مثلاً آخرین ایستگاه")}
              <Field label="قالب اثر *">
                <select
                  className="select"
                  data-f="genre"
                  value={p.genre}
                  onChange={(e) => patch({ genre: e.target.value })}
                >
                  <option value="">انتخاب کنید</option>
                  {config.genres.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </Field>
              <Field full label="خلاصه کوتاه (لاگ‌لاین) *">
                <textarea
                  className="textarea"
                  data-f="summary"
                  maxLength={200}
                  value={p.summary}
                  onChange={(e) => patch({ summary: e.target.value })}
                />
                <span className="counter">{fa(p.summary.length)} / ۲۰۰</span>
              </Field>
              <Field label="استان *">
                <select
                  className="select"
                  data-f="province"
                  aria-label="استان"
                  value={p.province}
                  onChange={(e) =>
                    patch({ province: e.target.value, city: "" })
                  }
                >
                  <option value="">استان را انتخاب کنید</option>
                  {[...locations]
                    .sort((a, b) => a.name.localeCompare(b.name, "fa"))
                    .map((l) => (
                      <option key={l.id}>{l.name}</option>
                    ))}
                </select>
              </Field>
              <Field label="شهر / محل اجرا *">
                <select
                  className="select"
                  data-f="city"
                  aria-label="شهر / محل اجرا"
                  value={p.city}
                  disabled={!province}
                  onChange={(e) => patch({ city: e.target.value })}
                >
                  <option value="">
                    {province
                      ? "شهر را انتخاب کنید"
                      : "ابتدا استان را انتخاب کنید"}
                  </option>
                  {province?.cities.map((city) => (
                    <option key={city}>{city}</option>
                  ))}
                </select>
              </Field>
              <Field label="زمان تقریبی شروع (اختیاری)">
                <ProjectDatePicker
                  id="start"
                  label="زمان تقریبی شروع"
                  value={p.start}
                  onChange={(start) => patch({ start })}
                />
              </Field>
              <Field label="زمان تقریبی پایان (اختیاری)">
                <ProjectDatePicker
                  id="end"
                  label="زمان تقریبی پایان"
                  value={p.end}
                  onChange={(end) => patch({ end })}
                />
              </Field>
              {!datesValid && (
                <p role="alert">
                  تاریخ‌ها را از تقویم انتخاب کنید؛ پایان پروژه نمی‌تواند قبل از
                  شروع آن باشد.
                </p>
              )}
              <Field full label="توضیحات تکمیلی">
                <textarea
                  className="textarea"
                  data-f="desc"
                  maxLength={8000}
                  value={p.desc}
                  onChange={(e) => patch({ desc: e.target.value })}
                />
              </Field>
              <Field full label="تصویر کاور">
                <span className="upload">
                  <span className="u-ico">
                    <Icon name="image-plus" />
                  </span>
                  <span>
                    <b>انتخاب تصویر کاور</b>
                    <span className="hint">
                      اگر بارگذاری نکنید، تصویر پیش‌فرض دسته استفاده می‌شود.
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      disabled={busy}
                      onChange={(e) =>
                        void attachment(e.target.files?.[0], "coverId")
                      }
                    />
                  </span>
                </span>
                {p.coverId > 0 && (
                  <img
                    className="project-cover-preview"
                    src={cover(p, config)}
                    alt="پیش‌نمایش کاور"
                  />
                )}
              </Field>
            </div>
          </>
        )}
        {step === 3 && (
          <>
            <h2>همه‌چیز درست است؟</h2>
            <p className="lead">اطلاعات پروژه را مرور و ثبت کنید.</p>
            <div className="summary">
              <div className="sum-cover">
                <img src={cover(p, config)} alt="" />
                <div>
                  <span className="chip">
                    {config.types.find((t) => t.id === p.type)?.title}
                  </span>
                  <h3>{p.name}</h3>
                  <p>{p.summary}</p>
                </div>
              </div>
              <div className="kv">
                {[
                  [
                    "حالت",
                    config.ownership.find((o) => o.id === p.owner)?.title,
                  ],
                  ["به نام", p.ownerName],
                  ["قالب", p.genre],
                  ["محل", p.city],
                  ["استان", p.province],
                  ["شروع", p.start],
                  ["پایان", p.end],
                ].map(([k, v]) => (
                  <div key={k}>
                    <span>{k}</span>
                    <b>{v || "—"}</b>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </Steps>
    </>
  );
}
function CallWizard({
  config,
  projects: initialProjects,
  existing,
  refresh,
  report,
}: Shared & { existing?: CastingCall }) {
  const app = useApp(),
    router = useRouter(),
    search = useSearchParams(),
    pid = Number(search.get("project")) || 0;
  const [c, setC] = useState<CastingData>(() =>
      existing ? castingBody(existing) : emptyCasting(pid),
    ),
    [step, setStep] = useState(pid ? 1 : 0),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(0),
    [error, setError] = useState("");
  const [projectSearch,setProjectSearch]=useState(''),[chosenProject,setChosenProject]=useState<Project|null>(null);
  const choices=useCollection<Project>('/projects?status=active&q='+encodeURIComponent(projectSearch));
  const projects=[...initialProjects,...(chosenProject?[chosenProject]:[]),...(choices.data?.items||[])];
  const patch = (v: Partial<CastingData>) => setC((old) => ({ ...old, ...v })),
    rules = (key: string, v: Partial<SubmissionRule>) =>
      setC((old) => ({
        ...old,
        subs: { ...old.subs, [key]: { ...old.subs[key], ...v } },
      }));
  const role = config.roleGroups
      .flatMap((g) => g.roles)
      .find((r) => r.id === c.role),
    project = projects.find((p) => p.id === c.projectId);
  const chooseRole = (r: Role) => {
    const subs: Record<string, SubmissionRule> = {};
    Object.keys(config.submissionTypes).forEach((k) => {
      subs[k] = {
        on: !!r.subs[k],
        required: true,
        dur: 60,
        count: 3,
        words: 300,
        brief: "",
        script: "",
        orient: "افقی",
        ...r.subs[k],
      };
    });
    patch({ role: r.id, subs });
  };
  const next = async (status = "open") => {
    if (step < 5) {
      setStep((s) => s + 1);
      return;
    }
    setC((old) => ({ ...old, status }));
    setBusy(true);
    setError("");
    try {
      const result = await request<{ id: number }>(
        existing ? `/calls/${existing.id}` : "/calls",
        {
          method: existing ? "PUT" : "POST",
          body: {
            data: castingBody({ ...c, status }),
            version: existing?.version || 0,
          },
        },
      );
      await refresh();
      setSaved(result.id);
      app.refreshNotices();
    } catch (e) {
      setError(e instanceof Error ? e.message : "انتشار ممکن نشد");
      report(e);
    } finally {
      setBusy(false);
    }
  };
  const input = (
    key: "title" | "desc" | "topic" | "lang" | "deadline" | "autoMsg",
    label: string,
    textarea = false,
    full = false,
  ) => (
    <Field label={label} full={full}>
      {textarea ? (
        <textarea
          className="textarea"
          data-c={key}
          value={c[key]}
          maxLength={key === "autoMsg" ? 2000 : 8000}
          onChange={(e) => patch({ [key]: e.target.value })}
        />
      ) : (
        <input
          className="input"
          data-c={key}
          value={c[key]}
          onChange={(e) => patch({ [key]: e.target.value })}
        />
      )}
    </Field>
  );
  const numeric = (key: "ageMin" | "ageMax" | "capacity") => (
    <input
      className="input"
      data-c={key}
      inputMode="numeric"
      value={fa(c[key])}
      onChange={(e) =>
        patch({ [key]: Number(toEn(e.target.value).replace(/\D/g, "")) })
      }
    />
  );
  const tags = (key: "looks" | "skills" | "voiceTone", values: string[]) => (
    <div className="tags-input">
      {values.map((v) => (
        <button
          key={v}
          className={`tag-opt ${c[key].includes(v) ? "on" : ""}`}
          onClick={() =>
            patch({
              [key]: c[key].includes(v)
                ? c[key].filter((x) => x !== v)
                : [...c[key], v],
            })
          }
        >
          {v}
        </button>
      ))}
    </div>
  );
  if (saved)
    return (
      <Success
        title={c.status === "draft" ? "پیش‌نویس ذخیره شد" : "فراخوان ذخیره شد"}
        text="لینک فراخوان را به اشتراک بگذارید و درخواست‌ها را در صفحه بازبینی دنبال کنید."
      >
        <Link className="btn btn-accent" href={`/calls/${saved}`}>
          بازبینی درخواست‌ها
        </Link>
        <Link className="btn" href={`/jobs?call=${saved}`}>
          مشاهده از نگاه متقاضی
        </Link>
      </Success>
    );
  const valid =
    step === 0
      ? !!project && project.type === "casting" && project.status === "active"
      : step === 1
        ? !!role
        : step === 2
          ? c.title.trim().length > 2 &&
            c.desc.trim().length > 5 &&
            c.ageMax >= c.ageMin
          : step === 3
            ? Object.values(c.subs).some((v) => v.on)
            : step === 4
              ? !!c.deadline && c.capacity > 0
              : true;
  return (
    <>
      <Heading
        icon="megaphone"
        eyebrow="ساخت فراخوان"
        title={existing ? "ویرایش فراخوان" : "فراخوان جدید"}
        lead="نقش را انتخاب کنید، دقیق توضیح دهید و مشخص کنید متقاضیان چه چیزی ارسال کنند تا بازبینی سریع‌تر و منصفانه‌تر شود."
      />
      {error && <p role="alert">{error}</p>}
      <Steps
        steps={CW}
        current={step}
        busy={busy}
        valid={valid}
        onBack={() => (step ? setStep((s) => s - 1) : router.push("/calls"))}
        onNext={() => void next()}
        submit="انتشار فراخوان"
      >
        {step === 0 && (
          <>
            <h2>برای کدام پروژه؟</h2>
            <p className="lead">
              پروژه کستینگ فعال موردنظر را برای ثبت فراخوان انتخاب کنید.
            </p>
            <input className="input" aria-label="جست‌وجوی پروژه" placeholder="نام پروژه را جست‌وجو کنید" value={projectSearch} onChange={e=>setProjectSearch(e.target.value)}/>
            <CollectionStatus paging={choices}/>
            <div className="opts">
              {(choices.data?.items||[])
                .filter((p) => p.type === "casting" && p.status === "active")
                .map((p) => (
                  <button
                    key={p.id}
                    className={`opt ${c.projectId === p.id ? "sel" : ""}`}
                    data-proj={p.id}
                    onClick={() => {setChosenProject(p);patch({ projectId: p.id })}}
                  >
                    <span className="o-ico">
                      <Icon
                        name={
                          config.ownership.find((o) => o.id === p.owner)
                            ?.icon || "user-round"
                        }
                      />
                    </span>
                    <b>{p.name}</b>
                    <small>
                      {p.genre} · {p.ownerName}
                    </small>
                  </button>
                ))}
              <Link className="opt" href="/projects/new">
                <span className="o-ico">
                  <Icon name="plus" />
                </span>
                <b>پروژه جدید</b>
                <small>ابتدا یک پروژه بسازید</small>
              </Link>
            </div>
          </>
        )}
        {step === 1 && (
          <>
            <h2>به چه کسی نیاز دارید؟</h2>
            <p className="lead">
              از لیست کستینگ یک نقش انتخاب کنید. بر اساس نقش، فایل‌های لازم
              پیشنهاد می‌شود.
            </p>
            {config.roleGroups.map((g) => (
              <div key={g.title}>
                <div className="role-group">{g.title}</div>
                <div className="roles">
                  {g.roles.map((r) => (
                    <button
                      key={r.id}
                      className={`role ${c.role === r.id ? "sel" : ""}`}
                      data-role={r.id}
                      onClick={() => chooseRole(r)}
                    >
                      <span className="o-ico">
                        <Icon name={r.icon} />
                      </span>
                      <b>{r.title}</b>
                      <small>{r.hint}</small>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
        {step === 2 && (
          <>
            <h2>توضیح نقش: {role?.title}</h2>
            <p className="lead">
              هرچه دقیق‌تر بنویسید، درخواست‌های مرتبط‌تری دریافت می‌کنید.
            </p>
            <div className="form">
              {input("title", "عنوان فراخوان *", false, true)}
              {input(
                "desc",
                performer.includes(c.role)
                  ? "توضیح نقش و شخصیت *"
                  : "شرح وظایف و انتظارات *",
                true,
                true,
              )}
              {performer.includes(c.role) ? (
                <div className="sub-panel field full">
                  <h4>
                    <Icon name="user-round-search" />
                    ویژگی‌ها
                  </h4>
                  <div className="form">
                    <div className="field">
                      <span>جنسیت</span>
                      <Seg
                        values={["زن", "مرد", "فرقی ندارد"]}
                        value={c.gender}
                        onChange={(gender) => patch({ gender })}
                      />
                    </div>
                    <div className="field">
                      <span>بازه سنی (نقش)</span>
                      <div className="range-row">
                        {numeric("ageMin")}
                        <span>تا</span>
                        {numeric("ageMax")}
                        <span>سال</span>
                      </div>
                    </div>
                    <div className="field full">
                      <span>
                        {c.role === "voice"
                          ? "رنگ صدا"
                          : "ویژگی‌های ظاهری (اختیاری)"}
                      </span>
                      {c.role === "voice"
                        ? tags("voiceTone", [
                            "گرم",
                            "بم",
                            "زیر",
                            "خش‌دار",
                            "نوجوان",
                            "کودک",
                            "روایی",
                            "حماسی",
                            "طنز",
                          ])
                        : tags("looks", [
                            "قد بلند",
                            "قد متوسط",
                            "لاغر",
                            "ورزیده",
                            "موی بلند",
                            "موی کوتاه",
                            "چهره شرقی",
                            "چشم روشن",
                          ])}
                    </div>
                    <div className="field full">
                      <span>مهارت‌های ویژه</span>
                      {tags("skills", [
                        "رانندگی",
                        "شنا",
                        "سوارکاری",
                        "آواز",
                        "رقص",
                        "نوازندگی",
                        "رزمی",
                        "لهجه شیرازی",
                        "لهجه مشهدی",
                        "زبان انگلیسی",
                        "ترکی آذری",
                      ])}
                    </div>
                    {input("lang", "زبان / لهجه")}
                  </div>
                </div>
              ) : (
                <>
                  <div className="field">
                    <span>حداقل سابقه</span>
                    <Seg
                      values={["فرقی ندارد", "۱+ سال", "۳+ سال", "۵+ سال"]}
                      value={c.exp}
                      onChange={(exp) => patch({ exp })}
                    />
                  </div>
                  {input(
                    "topic",
                    c.role === "writer"
                      ? "ژانر / موضوع"
                      : "نرم‌افزار / تجهیزات",
                  )}
                </>
              )}
              <div className="field">
                <span>نوع همکاری</span>
                <Seg
                  values={["قراردادی", "روزمزد", "پاره‌وقت", "داوطلبانه"]}
                  value={c.coop}
                  onChange={(coop) => patch({ coop })}
                />
              </div>
              <div className="field">
                <span>دستمزد</span>
                <Seg
                  values={["توافقی", "مشخص", "بدون دستمزد"]}
                  value={c.fee}
                  onChange={(fee) => patch({ fee })}
                />
              </div>
            </div>
          </>
        )}
        {step === 3 && (
          <>
            <h2>متقاضیان چه چیزی ارسال کنند؟</h2>
            <p className="lead">
              هر نوع ارسالی را روشن کنید و برایش راهنما، محدودیت و متن مرجع
              بگذارید.
            </p>
            <div className="suggest">
              <Icon name="wand-sparkles" />
              <div>
                بر اساس نقش <b>«{role?.title}»</b> موارد زیر پیشنهاد و فعال
                شده‌اند.
              </div>
            </div>
            <div className="reqs">
              {Object.entries(config.submissionTypes).map(([k, s]) => {
                const v = c.subs[k];
                if (!v) return null;
                return (
                  <div
                    key={k}
                    className={`req ${v.on ? "on" : ""}`}
                    data-req={k}
                  >
                    <button
                      className="req-head"
                      aria-expanded={v.on}
                      onClick={() => rules(k, { on: !v.on })}
                    >
                      <span className="o-ico">
                        <Icon name={s.icon} />
                      </span>
                      <div>
                        <b>
                          {s.title}{" "}
                          {role?.subs[k] && (
                            <span className="chip accent">پیشنهادی</span>
                          )}
                        </b>
                        <small>{s.desc}</small>
                      </div>
                      <span className={`switch ${v.on ? "on" : ""}`} />
                    </button>
                    <div className="req-body">
                      <div>
                        <div className="form">
                          {["audio", "video"].includes(k) && (
                            <Field label="حداکثر مدت">
                              <select
                                className="select"
                                value={v.dur}
                                onChange={(e) =>
                                  rules(k, { dur: Number(e.target.value) })
                                }
                              >
                                {[30, 60, 90, 120, 180].map((n) => (
                                  <option key={n} value={n}>
                                    {fa(n)} ثانیه
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                          {k === "video" && (
                            <div className="field">
                              <span>جهت تصویر</span>
                              <Seg
                                values={["افقی", "عمودی"]}
                                value={v.orient}
                                onChange={(orient) => rules(k, { orient })}
                              />
                            </div>
                          )}
                          {k === "image" && (
                            <Field label="تعداد عکس">
                              <select
                                className="select"
                                value={v.count}
                                onChange={(e) =>
                                  rules(k, { count: Number(e.target.value) })
                                }
                              >
                                {[1, 3, 5, 8, 10].map((n) => (
                                  <option key={n} value={n}>
                                    {fa(n)} عکس
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                          {k === "text" && (
                            <Field label="حداکثر کلمات">
                              <select
                                className="select"
                                value={v.words}
                                onChange={(e) =>
                                  rules(k, { words: Number(e.target.value) })
                                }
                              >
                                {[150, 300, 500, 1000].map((n) => (
                                  <option key={n} value={n}>
                                    {fa(n)} کلمه
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                          <div className="field">
                            <span>الزامی؟</span>
                            <Seg
                              values={["الزامی", "اختیاری"]}
                              value={v.required ? "الزامی" : "اختیاری"}
                              onChange={(value) =>
                                rules(k, { required: value === "الزامی" })
                              }
                            />
                          </div>
                          {["text", "audio", "video"].includes(k) && (
                            <Field
                              full
                              label={
                                k === "text"
                                  ? "سؤال یا موضوع"
                                  : "متن / دیالوگ مرجع"
                              }
                            >
                              <textarea
                                className="textarea"
                                value={v.script}
                                onChange={(e) =>
                                  rules(k, { script: e.target.value })
                                }
                              />
                            </Field>
                          )}
                          <Field full label="راهنما برای متقاضی">
                            <input
                              className="input"
                              value={v.brief}
                              onChange={(e) =>
                                rules(k, { brief: e.target.value })
                              }
                            />
                          </Field>
                          {k === "file" && (
                            <span className="hint">
                              فایل PDF، حداکثر ۲۰ مگابایت
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {step === 4 && (
          <>
            <h2>انتشار و تنظیمات بازبینی</h2>
            <p className="lead">
              مهلت، ظرفیت و نحوه نمایش فراخوان را مشخص کنید.
            </p>
            <div className="form">
              {input("deadline", "مهلت ارسال (شمسی یا YYYY-MM-DD)")}
              <Field label="تعداد نفرات مورد نیاز">{numeric("capacity")}</Field>
              <div className="field full">
                <span>نمایش فراخوان</span>
                <div className="opts compact">
                  {[
                    ["public", "عمومی", "globe"],
                    ["link", "فقط با لینک", "link-2"],
                    ["invite", "فقط دعوتی", "lock"],
                  ].map(([v, t, i]) => (
                    <button
                      key={v}
                      className={`opt ${c.visibility === v ? "sel" : ""}`}
                      onClick={() => patch({ visibility: v })}
                    >
                      <span className="o-ico">
                        <Icon name={i} />
                      </span>
                      <b>{t}</b>
                    </button>
                  ))}
                </div>
              </div>
              {input("autoMsg", "پیام خودکار پس از ارسال درخواست", true, true)}
              <div className="field full">
                <div className="perm">
                  <span className="o-ico">
                    <Icon name="users" />
                  </span>
                  <div>
                    <b>بازبین این فراخوان</b>
                    <small>
                      {`${app.account.first} ${app.account.last}`.trim() ||
                        "مالک پروژه"}
                    </small>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
        {step === 5 && project && (
          <>
            <h2>پیش‌نمایش از نگاه متقاضی</h2>
            <p className="lead">
              پس از انتشار، درخواست‌ها در صفحه بازبینی جمع می‌شوند.
            </p>
            <div className="summary">
              <div className="sum-cover">
                <img src={cover(project, config)} alt="" />
                <div>
                  <span className="chip">{role?.title}</span>
                  <h3>{c.title}</h3>
                  <p>
                    {project.name} · {project.ownerName}
                  </p>
                  <p>{c.desc}</p>
                </div>
              </div>
              <div>
                <div className="kv">
                  {[
                    [
                      "جنسیت / سن",
                      `${c.gender} · ${fa(c.ageMin)} تا ${fa(c.ageMax)} سال`,
                    ],
                    ["همکاری", c.coop + " · " + c.fee],
                    ["مهلت", c.deadline],
                    ["ظرفیت", fa(c.capacity) + " نفر"],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <span>{k}</span>
                      <b>{v}</b>
                    </div>
                  ))}
                </div>
                <h4>ارسالی‌های لازم</h4>
                {Object.entries(c.subs)
                  .filter(([, v]) => v.on)
                  .map(([k, v]) => (
                    <div key={k} className="perm">
                      <span className="o-ico">
                        <Icon name={config.submissionTypes[k].icon} />
                      </span>
                      <div>
                        <b>{config.submissionTypes[k].title}</b>
                        <small>{v.brief}</small>
                      </div>
                      <span className="chip accent">
                        {v.required ? "الزامی" : "اختیاری"}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </>
        )}
        {step === 5 && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => void next("draft")}
          >
            <Icon name="save" />
            ذخیره پیش‌نویس
          </button>
        )}
      </Steps>
    </>
  );
}
function CallReview({
  config,
  projects,
  call: c,
  refresh,
  report,
}: Shared & { call: CastingCall }) {
  const app = useApp(),
    search = useSearchParams(),
    [items, setItems] = useState<Applicant[]>([]),
    [page,setPage]=useState(1),
    [pageData,setPageData]=useState<Page<Applicant>|null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("all"),
    [sort, setSort] = useState("new"),
    [selected, setSelected] = useState<Applicant | null>(null),
    [busy, setBusy] = useState(false),
    [requestOpen, setRequestOpen] = useState(false),
    [requestType, setRequestType] = useState("resend_video"),
    [message, setMessage] = useState(""),
    [hours, setHours] = useState(72),
    [invite, setInvite] = useState(""),
    [inviteOpen, setInviteOpen] = useState(false);
  const saving = useRef(false),
    selectedRef = useRef<Applicant | null>(null),
    dirty = useRef(false);
  const p = projects.find((p) => p.id === c.projectId)!,
    role = config.roleGroups
      .flatMap((g) => g.roles)
      .find((r) => r.id === c.role),
    subKeys = Object.entries(c.subs)
      .filter(([, v]) => v.on)
      .map(([k]) => k);
  const listGeneration=useRef(0),appId=search.get('app');
  const load=useCallback(async()=>{
    const generation=++listGeneration.current;
    const data=await request<Page<Applicant>>(`/calls/${c.id}/applications?page=${page}&limit=12&status=${filter}&sort=${sort}`);
    if(generation===listGeneration.current){setItems(data.items);setPageData(data)}
    return data.items;
  },[c.id,page,filter,sort]);
  useEffect(()=>{let active=true;setLoading(true);setError('');load().then(()=>{if(active)setLoading(false)}).catch(e=>{if(active){setError(e.message);setLoading(false)}});return ()=>{active=false;listGeneration.current++}},[load]);
  useEffect(()=>{if(!appId||!/^\d+$/.test(appId))return;let active=true;request<Applicant>(`/calls/${c.id}/applications/${appId}`).then(found=>{if(active){setSelected(found);selectedRef.current=found}}).catch(e=>{if(active)setError(e.message)});return ()=>{active=false}},[c.id,appId]);
  useEffect(() => {
    if (selected) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load().catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [load, selected]);
  const choose = (a: Applicant | null) => {
    setSelected(a);
    selectedRef.current = a;
    dirty.current = false;
  };
  const patch = (v: Partial<Applicant>) => {
    setSelected((old) => {
      if (!old) return old;
      const value = { ...old, ...v };
      selectedRef.current = value;
      dirty.current = true;
      return value;
    });
  };
  const save = async (status?: string, close = false) => {
    const a = selectedRef.current;
    if (!a || saving.current) return false;
    saving.current = true;
    setBusy(true);
    try {
      const result = await request<{ version: number }>(
        `/applications/${a.id}/review`,
        {
          method: "PUT",
          body: {
            status: status || a.status,
            rating: a.rating,
            note: a.note,
            version: a.version,
          },
        },
      );
      const value = {
        ...a,
        status: status || a.status,
        version: result.version,
      };
      setSelected(value);
      selectedRef.current = value;
      dirty.current = false;
      await load();
      app.refreshNotices();
      if (close) choose(null);
      return true;
    } catch (e) {
      report(e);
      return false;
    } finally {
      setBusy(false);
      saving.current = false;
    }
  };
  const close = () => {
    if (busy) return;
    if (dirty.current) {
      void save(undefined, true);
      return;
    }
    choose(null);
  };
  const sendRequest = async () => {
    const a = selectedRef.current;
    if (!a || busy) return;
    if (dirty.current && !(await save())) return;
    setBusy(true);
    try {
      await request(`/applications/${a.id}/requests`, {
        method: "POST",
        body: {
          type: requestType,
          message,
          hours,
          version: selectedRef.current!.version,
        },
      });
      await load();
      choose(await request<Applicant>(`/calls/${c.id}/applications/${a.id}`));
      setRequestOpen(false);
      app.refreshNotices();
      app.toast("درخواست برای متقاضی ارسال شد", "send");
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(
        location.origin + `/jobs?call=${c.id}`,
      );
      app.toast("لینک فراخوان کپی شد", "link");
    } catch (e) {
      report(e);
    }
  };
  const list = items;
  return (
    <>
      <section className="call-hero rise">
        <img src={cover(p, config)} alt="" />
        <div className="eyebrow">
          <Icon name={role?.icon || "megaphone"} />
          {role?.title} · {p.name}
        </div>
        <h1 className="split-text">{c.title}</h1>
        <p>{c.desc}</p>
        <div className="chips">
          <span className="chip">
            <Icon name="user-round" />
            {c.gender} · {fa(c.ageMin)}–{fa(c.ageMax)} سال
          </span>
          <span className="chip">
            <Icon name="calendar-clock" />
            مهلت {fa(c.deadline)}
          </span>
          {subKeys.map((k) => (
            <span className="chip" key={k}>
              <Icon name={config.submissionTypes[k].icon} />
              {config.submissionTypes[k].title}
            </span>
          ))}
        </div>
        <div className="project-hero-bottom">
          <div className="stats">
            {[
              [pageData?.counts?.all || 0, "درخواست"],
              [c.views, "بازدید"],
              [c.daysLeft, "روز مانده"],
              [c.capacity, "ظرفیت"],
            ].map(([n, t]) => (
              <div key={t}>
                <b className="num">{fa(n)}</b>
                <small>{t}</small>
              </div>
            ))}
          </div>
          <div className="actions">
            <button className="btn" onClick={() => void share()}>
              <Icon name="share-2" />
              اشتراک لینک
            </button>
            <Link href={`/calls/${c.id}/edit`} className="btn">
              <Icon name="pencil" />
              ویرایش
            </Link>
            <button
              className="btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await request(`/calls/${c.id}/status`, {
                    method: "PATCH",
                    body: {
                      status: c.status === "open" ? "closed" : "open",
                      version: c.version,
                    },
                  });
                  await refresh();
                } catch (e) {
                  report(e);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Icon name={c.status === "open" ? "pause" : "send"} />
              {c.status === "open" ? "بستن فراخوان" : "انتشار فراخوان"}
            </button>
            <button className="btn" onClick={() => setInviteOpen(true)}>
              <Icon name="user-plus" />
              دعوت متقاضی
            </button>
          </div>
        </div>
      </section>
      <div className="pipeline">
        {["all", ...Object.keys(config.statuses)].map((k, i) => (
          <button
            key={k}
            className={`pipe rise ${filter === k ? "on" : ""}`}
            style={
              {
                ...stagger(i),
                "--tone": config.statuses[k]?.tone || "var(--text-2)",
                "--tone-soft": config.statuses[k]?.soft || "var(--surface-2)",
              } as CSSProperties
            }
            onClick={() => {setFilter(k);setPage(1)}}
          >
            <small>
              <i />
              {k === "all" ? "همه" : config.statuses[k].title}
            </small>
            <b className="num">
              {fa(pageData?.counts?.[k] || 0)}
            </b>
          </button>
        ))}
      </div>
      <div className="toolbar project-review-toolbar">
        <div className="sel-wrap sel-modern">
          <select
            className="select"
            aria-label="مرتب‌سازی متقاضیان"
            value={sort}
            onChange={(e) => {setSort(e.target.value);setPage(1)}}
          >
            <option value="new">جدیدترین</option>
            <option value="rating">بیشترین امتیاز</option>
          </select>
          <Icon name="chevron-down" />
        </div>
        <div className="sel-wrap sel-modern">
          <select
            className="select"
            aria-label="وضعیت متقاضیان"
            value={filter}
            onChange={(e) => {setFilter(e.target.value);setPage(1)}}
          >
            <option value="all">همه وضعیت‌ها</option>
            {Object.entries(config.statuses).map(([k, s]) => (
              <option key={k} value={k}>
                {s.title}
              </option>
            ))}
          </select>
          <Icon name="chevron-down" />
        </div>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : loading ? (
        <p role="status">در حال دریافت متقاضیان…</p>
      ) : !list.length ? (
        <Empty
          icon="inbox"
          title="درخواستی در این وضعیت نیست"
          text="فیلتر را تغییر دهید یا منتظر درخواست‌های تازه بمانید."
        />
      ) : (
        <div className="apps">
          {list.map((a, i) => (
            <button
              className={`card app-card rise ${a.status === "short" ? "is-short" : ""}`}
              style={stagger(i)}
              key={a.id}
              data-app={a.id}
              onClick={() => choose(a)}
            >
              <div className="app-top">
                <div>
                  <b>{a.name || "متقاضی"}</b>
                  <small>
                    {a.age ? fa(a.age) + " ساله · " : ""}
                    {a.city}
                  </small>
                </div>
                <Chip status={a.status} config={config} />
              </div>
              {a.payload.files.image?.[0] ? (
                <div className="app-thumb">
                  <img src={a.payload.files.image[0].url} alt="نمونه ارسالی" />
                </div>
              ) : a.payload.files.video?.[0] ? (
                <div className="app-thumb">
                  <video
                    preload="metadata"
                    src={a.payload.files.video[0].url}
                  />
                  <span className="play">
                    <Icon name="play" />
                  </span>
                </div>
              ) : a.payload.values.text ? (
                <div className="text-sub project-text-preview">
                  {a.payload.values.text}
                </div>
              ) : (
                <div className="project-app-placeholder">
                  <Icon name={role?.icon || "user-round"} />
                </div>
              )}
              <div className="app-files">
                {Object.entries(a.payload.files)
                  .filter(([, files]) => files.length)
                  .map(([k]) => (
                    <span className="chip" key={k}>
                      <Icon name={config.submissionTypes[k]?.icon || "file"} />
                      {config.submissionTypes[k]?.title || k}
                    </span>
                  ))}
              </div>
              <div className="app-meta">
                <span className="stars">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Icon
                      key={n}
                      name="star"
                      className={n > a.rating ? "off" : ""}
                    />
                  ))}
                </span>
                <span>{date(a.createdAt)}</span>
                {a.requests.some((r) => !r.completedAt) && (
                  <span className="chip accent">درخواست باز</span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
      <CollectionPager data={pageData} onPage={setPage} busy={loading||busy}/>
      <Dialog
        id="applicantReview"
        open={!!selected}
        onClose={close}
        busy={busy}
        labelledBy="applicantTitle"
        closeAttribute="data-close-applicant"
        wrapClass="project-drawer-wrap"
        className="drawer project-applicant-drawer"
      >
        {selected && (
          <>
            <div className="drawer-head">
              <div className="actions">
                <h2 id="applicantTitle">{selected.name || "متقاضی"}</h2>
                <Chip status={selected.status} config={config} />
              </div>
              <small>
                {c.title} · ارسال {date(selected.createdAt)}
              </small>
              <button
                className="icon-btn drawer-close"
                onClick={close}
                disabled={busy}
                aria-label="بستن"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="drawer-body">
              <div className="d-grid">
                <div className="d-col stagger">
                  <div className="facts">
                    {[
                      [
                        "سن",
                        selected.age ? fa(selected.age) + " سال" : "ثبت نشده",
                      ],
                      ["شهر", selected.city || "ثبت نشده"],
                      ["قد", selected.height || "ثبت نشده"],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <small>{k}</small>
                        <b>{v}</b>
                      </div>
                    ))}
                  </div>
                  <div className="d-sec">
                    <h4>درباره</h4>
                    <div className="text-sub">
                      {selected.bio || "بیوگرافی ثبت نشده است."}
                    </div>
                  </div>
                  {Object.entries(selected.payload.values)
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div className="d-sec" key={k}>
                        <h4>{config.submissionTypes[k]?.title || k}</h4>
                        {k === "link" ? (
                          <a
                            href={/^https?:\/\//.test(v) ? v : undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {v}
                          </a>
                        ) : (
                          <div
                            className="text-sub"
                            style={{ whiteSpace: "pre-wrap" }}
                          >
                            {v}
                          </div>
                        )}
                      </div>
                    ))}
                  {Object.entries(selected.payload.files)
                    .filter(([, files]) => files.length)
                    .map(([key, files]) => (
                      <div className="d-sec" key={key}>
                        <h4>{config.submissionTypes[key]?.title || key}</h4>
                        <div
                          className={
                            key === "image"
                              ? "project-applicant-images"
                              : "project-applicant-files"
                          }
                        >
                          {files.map((m) => (
                            <div key={m.id}>
                              {key === "image" ? (
                                <a
                                  href={m.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <img src={m.url} alt={m.name} />
                                </a>
                              ) : key === "video" ? (
                                <video
                                  src={m.url}
                                  controls
                                  preload="metadata"
                                />
                              ) : key === "audio" ? (
                                <audio
                                  src={m.url}
                                  controls
                                  preload="metadata"
                                />
                              ) : (
                                <a className="btn" href={m.url} download>
                                  <Icon name="download" />
                                  {m.name}
                                </a>
                              )}
                              {m.projectTitle && <p>{m.projectTitle}</p>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
                <div className="d-col stagger">
                  <div className="d-sec">
                    <h4>ارزیابی</h4>
                    <div className="rate-big" data-rate={selected.id}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          disabled={busy}
                          key={n}
                          className={n <= selected.rating ? "on" : ""}
                          aria-label={fa(n) + " ستاره"}
                          onClick={() => patch({ rating: n })}
                        >
                          <Icon name="star" />
                        </button>
                      ))}
                    </div>
                    <textarea
                      className="textarea"
                      aria-label="یادداشت داخلی"
                      data-note={selected.id}
                      placeholder="یادداشت داخلی (فقط مالک پروژه می‌بیند)"
                      maxLength={8000}
                      value={selected.note}
                      disabled={busy}
                      onChange={(e) => patch({ note: e.target.value })}
                    />
                  </div>
                  <div className="d-sec">
                    <h4>وضعیت</h4>
                    <div className="status-pick">
                      {Object.entries(config.statuses).map(([k, s]) => (
                        <button
                          key={k}
                          data-setstatus={k}
                          disabled={busy}
                          className={selected.status === k ? "on" : ""}
                          style={
                            {
                              "--tone": s.tone,
                              "--tone-soft": s.soft,
                            } as CSSProperties
                          }
                          onClick={() => void save(k)}
                        >
                          <i />
                          {s.title}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="d-sec">
                    <h4>درخواست‌ها و پیگیری</h4>
                    <div className="timeline">
                      {selected.events.map((e) => (
                        <div className="tl" key={e.id}>
                          <span className="t-ico">
                            <Icon name="inbox" />
                          </span>
                          <div className="t-body">
                            <b>
                              {e.kind === "submitted"
                                ? "درخواست ثبت شد"
                                : "پیگیری درخواست"}
                            </b>
                            <p>{e.message}</p>
                            <small>
                              {e.actor} · {date(e.createdAt)}
                            </small>
                          </div>
                        </div>
                      ))}
                      {selected.requests.map((r) => (
                        <div className="tl" key={r.id}>
                          <span className="t-ico">
                            <Icon name="send" />
                          </span>
                          <div className="t-body">
                            <b>
                              {
                                config.requestTypes.find((t) => t.id === r.type)
                                  ?.title
                              }
                            </b>
                            <p>{r.message}</p>
                            <small>
                              {r.completedAt
                                ? "پاسخ دریافت شد"
                                : "در انتظار پاسخ"}{" "}
                              · مهلت {date(r.deadline)}
                            </small>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="drawer-foot">
              <button
                className="btn btn-success"
                data-act="save-close"
                disabled={busy}
                onClick={() => void save(undefined, true)}
              >
                <Icon name="save" />
                ذخیره و بستن
              </button>
              <button
                className="btn btn-accent"
                data-act="request"
                disabled={busy}
                onClick={() => {
                  setMessage("");
                  setRequestOpen(true);
                }}
              >
                <Icon name="send" />
                درخواست از متقاضی
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => void save("short")}
              >
                <Icon name="star" />
                لیست کوتاه
              </button>
              <button
                className="btn btn-ghost btn-danger"
                disabled={busy}
                onClick={() => void save("rejected")}
              >
                <Icon name="x" />
                رد
              </button>
              <span style={{ marginInlineStart: "auto", display: "flex" }}>
                {[-1, 1].map((dir) => (
                  <button
                    className="icon-btn"
                    key={dir}
                    disabled={busy}
                    aria-label={dir < 0 ? "قبلی" : "بعدی"}
                    onClick={async () => {
                      if (dirty.current && !(await save())) return;
                      const index = items.findIndex(
                        (a) => a.id === selected.id,
                      );
                      choose(
                        items[(index + dir + items.length) % items.length],
                      );
                    }}
                  >
                    <Icon name={dir < 0 ? "chevron-right" : "chevron-left"} />
                  </button>
                ))}
              </span>
            </div>
          </>
        )}
      </Dialog>
      <Dialog
        id="applicantRequest"
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        busy={busy}
        labelledBy="requestTitle"
        closeAttribute="data-close-request"
      >
        <div className="modal-head">
          <div>
            <h3 id="requestTitle">درخواست از {selected?.name}</h3>
            <p>
              یک درخواست مشخص بفرستید؛ متقاضی همان مورد را در فرصت‌های من تکمیل
              می‌کند.
            </p>
          </div>
          <button
            className="icon-btn"
            disabled={busy}
            onClick={() => setRequestOpen(false)}
            aria-label="بستن"
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">
          <div className="req-types">
            {config.requestTypes.map((r) => (
              <button
                key={r.id}
                className={`opt ${requestType === r.id ? "sel" : ""}`}
                onClick={() => setRequestType(r.id)}
              >
                <span className="o-ico">
                  <Icon name={r.icon} />
                </span>
                <b>{r.title}</b>
              </button>
            ))}
          </div>
          <Field label="توضیح برای متقاضی">
            <textarea
              className="textarea"
              id="rqText"
              value={message}
              maxLength={2500}
              onChange={(e) => setMessage(e.target.value)}
            />
          </Field>
          <div className="field">
            <span>مهلت پاسخ</span>
            <div className="seg-ctl">
              {[
                [24, "۲۴ ساعت"],
                [72, "۳ روز"],
                [168, "۱ هفته"],
              ].map(([n, t]) => (
                <button
                  key={n}
                  className={hours === n ? "on" : ""}
                  onClick={() => setHours(Number(n))}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <p className="note">
            متقاضی اعلان را در حساب کاربری خود دریافت می‌کند.
          </p>
        </div>
        <div className="modal-foot">
          <button
            className="btn"
            disabled={busy}
            onClick={() => setRequestOpen(false)}
          >
            انصراف
          </button>
          <button
            className="btn btn-accent"
            id="rqSend"
            disabled={busy || message.trim().length < 5}
            onClick={() => void sendRequest()}
          >
            ارسال درخواست
          </button>
        </div>
      </Dialog>
      <Dialog
        id="callInvitation"
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        busy={busy}
        labelledBy="inviteTitle"
        closeAttribute="data-close-invite"
      >
        <div className="modal-head">
          <h3 id="inviteTitle">دعوت متقاضی</h3>
          <button
            className="icon-btn"
            onClick={() => setInviteOpen(false)}
            aria-label="بستن"
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">
          <Field label="شناسه عمومی کاربر">
            <input
              className="input"
              dir="ltr"
              value={invite}
              onChange={(e) => setInvite(e.target.value)}
            />
          </Field>
          <p>کاربر دعوت‌شده بدون نیاز به پلن پولی می‌تواند درخواست بفرستد.</p>
        </div>
        <div className="modal-foot">
          <button
            className="btn btn-accent"
            disabled={busy || !invite.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await request(`/calls/${c.id}/invitations`, {
                  method: "POST",
                  body: { handle: invite.trim() },
                });
                setInviteOpen(false);
                app.toast("دعوت ارسال شد", "mail");
              } catch (e) {
                report(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            ارسال دعوت
          </button>
        </div>
      </Dialog>
    </>
  );
}
