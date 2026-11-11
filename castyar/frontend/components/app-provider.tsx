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
import { APIError, request, upload } from "@/lib/api";
import { DEFAULT_AVATAR, fa, toEn, MAX_FILE, OK_TYPES } from "@/lib/content";
import {
  catalogMedia,
  cleanCatalogProfile,
  emptyCatalogProfile,
  loadCatalog,
  missingRequired,
  type Catalog,
  type CatalogProfile,
} from "@/lib/catalog";
import {
  emptyAccount,
  normaliseProfile,
  normaliseSpecialty,
  type Account,
  type Me,
  type Media,
  type Notice,
  type Profile,
  type Specialty,
  type Theme,
} from "@/lib/types";
type Phase = "loading" | "ready" | "anonymous" | "error";
interface Toast {
  id: number;
  message: string;
  icon: string;
  error: boolean;
}
interface AvatarDraft {
  file: File | null;
  url?: string;
}
function useApplication(initialMe: Me | null) {
  const [phase, setPhase] = useState<Phase>("loading"),
    [connectionError, setConnectionError] = useState("");
  // Definitions come from the catalog API; onboarding keeps the signup steps
  // open after the account is created.
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [catalogUploads, setCatalogUploads] = useState(0),
    [onboarding, setOnboarding] = useState(false);
  const [me, setMe] = useState<Me | null>(initialMe),
    [account, setAccount] = useState<Account>(
      initialMe?.account || emptyAccount,
    ),
    [nid, setNid] = useState(initialMe?.profile.nid || "");
  const [profile, setProfile] = useState<Profile>(() =>
    normaliseProfile(initialMe?.profile),
  );
  const [theme, setTheme] = useState<Theme>(
      initialMe?.preferences.theme || "light",
    ),
    [themeBusy, setThemeBusy] = useState(false);
  const [accountDirty, setAccountDirty] = useState(false),
    [profileDirty, setProfileDirty] = useState(false),
    [accountSaving, setAccountSaving] = useState(false),
    [profileSaving, setProfileSaving] = useState(false);
  const [serverAvatar, setServerAvatar] = useState(
      initialMe?.profile.avatar || "",
    ),
    [avatarDraft, setAvatarDraft] = useState<AvatarDraft | null>(null);
  const [specialties, setSpecialties] = useState<Specialty[]>([]),
    [specialtyDraft, setSpecialtyDraft] = useState<Specialty | null>(null),
    [specialtyEditor, setSpecialtyEditor] = useState<Specialty | null>(null),
    [notices, setNotices] = useState<Notice[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]),
    [saveNotice, setSaveNotice] = useState({
      message: "تغییرات پروفایل عمومی ثبت شد",
      key: 0,
      visible: false,
    });
  const [calendarOpen, setCalendarOpen] = useState(false),
    [cropFile, setCropFile] = useState<File | null>(null),
    [logoutOpen, setLogoutOpen] = useState(false);
  const version = useRef(initialMe?.version || 0),
    conflicted = useRef(false),
    queue = useRef<Promise<unknown>>(Promise.resolve()),
    lastProfile = useRef(normaliseProfile(initialMe?.profile));
  const objectURLs = useRef(new Set<string>()),
    timers = useRef(new Set<ReturnType<typeof setTimeout>>()),
    counter = useRef(0),
    saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((message: string, icon = "info", error = false) => {
    const id = ++counter.current;
    setToasts((prev) => [...prev, { id, message, icon, error }]);
    const timer = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      timers.current.delete(timer);
    }, 3500);
    timers.current.add(timer);
  }, []);
  const report = useCallback(
    (error: unknown, prefix = "") => {
      if (error instanceof APIError && error.status === 401)
        setPhase("anonymous");
      toast(
        prefix +
          (error instanceof Error ? error.message : "انجام درخواست ممکن نشد."),
        "circle-alert",
        true,
      );
    },
    [toast],
  );
  const showSaved = useCallback((message: string) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveNotice((prev) => ({ message, key: prev.key + 1, visible: true }));
    saveTimer.current = setTimeout(
      () => setSaveNotice((prev) => ({ ...prev, visible: false })),
      2000,
    );
  }, []);
  const revoke = useCallback((url: string) => {
    if (objectURLs.current.delete(url)) URL.revokeObjectURL(url);
  }, []);
  const preview = useCallback((file: File) => {
    const url = URL.createObjectURL(file);
    objectURLs.current.add(url);
    return url;
  }, []);
  useEffect(() => {
    const urls = objectURLs.current,
      timerSet = timers.current;
    return () => {
      urls.forEach(URL.revokeObjectURL);
      timerSet.forEach(clearTimeout);
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (accountDirty || profileDirty || accountSaving || profileSaving) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [accountDirty, profileDirty, accountSaving, profileSaving]);
  const boot = useCallback(async (seed?: Me | null) => {
    try {
      const user = seed || (await request<Me>("/me"));
      const [records, notifications, definitions] = await Promise.all([
        request<Specialty[]>("/specialties"),
        request<Notice[]>("/notifications"),
        loadCatalog(),
      ]);
      setCatalog(definitions);
      setMe(user);
      setSpecialtyEditor(null);
      setAccount(user.account);
      setNid(user.profile.nid || "");
      setProfile(normaliseProfile(user.profile));
      setServerAvatar(user.profile.avatar || "");
      setAvatarDraft(null);
      setTheme(user.preferences.theme);
      version.current = user.version;
      lastProfile.current = normaliseProfile(user.profile);
      conflicted.current = false;
      const normalized = records.map(normaliseSpecialty);
      setSpecialties(
        normalized.filter((record) => record.status === "submitted"),
      );
      setSpecialtyDraft(
        normalized.find((record) => record.status === "draft") || null,
      );
      setNotices(notifications);
      setAccountDirty(false);
      setProfileDirty(false);
      setPhase("ready");
    } catch (error) {
      if (error instanceof APIError && error.status === 401) {
        setPhase("anonymous");
        return;
      }
      setConnectionError(
        error instanceof Error ? error.message : "اتصال برقرار نشد",
      );
      setPhase("error");
    }
  }, []);
  const initialSnapshot = useRef(initialMe);
  useEffect(() => {
    void boot(initialSnapshot.current);
  }, [boot]);
  function serial<T>(work: () => Promise<T>): Promise<T> {
    const task = queue.current.then(work);
    queue.current = task.catch(() => {});
    return task;
  }
  const editAccount = (patch: Partial<Account>) => {
    setAccount((prev) => ({ ...prev, ...patch }));
    setAccountDirty(true);
  };
  const editNid = (value: string) => {
    setNid(fa(toEn(value).replace(/\D/g, "").slice(0, 10)));
    setAccountDirty(true);
  };
  const editProfile = (patch: Partial<Profile>) => {
    setProfile((prev) => ({ ...prev, ...patch }));
    setProfileDirty(true);
  };
  type CatalogPatch =
    | Partial<CatalogProfile>
    | ((prev: CatalogProfile) => Partial<CatalogProfile>);
  const editCatalog = (patch: CatalogPatch) => {
    setProfile((prev) => {
      const current = prev.catalog || emptyCatalogProfile();
      return {
        ...prev,
        catalog: {
          ...current,
          ...(typeof patch === "function" ? patch(current) : patch),
        },
      };
    });
    setProfileDirty(true);
  };
  const trackUpload = useCallback(
    (delta: number) => setCatalogUploads((count) => count + delta),
    [],
  );
  function catalogProblem(value: CatalogProfile | undefined) {
    if (catalogUploads) return "تا پایان بارگذاری فایل‌ها صبر کنید.";
    if (!value) return "";
    const missing = missingRequired(catalog, value)[0];
    return missing ? `تکمیل «${missing.label}» الزامی است.` : "";
  }
  async function deleteRemoved(before: Profile, after: Profile) {
    const urls = (p: Profile) =>
        [...p.gallery, ...p.awards, ...catalogMedia(p.catalog)].map(
          (media) => media.url,
        ),
      keep = new Set(urls(after)),
      removed = urls(before).filter((url) => url && !keep.has(url));
    await Promise.all(
      removed.map((url) =>
        request(url.replace("/api/v1", ""), { method: "DELETE" }).catch(
          () => {},
        ),
      ),
    );
  }
  /** Saves only the catalog answers on top of the last saved profile. */
  async function saveCatalog(value: CatalogProfile) {
    const problem = catalogProblem(value);
    if (problem) {
      toast(problem, "circle-alert", true);
      return false;
    }
    try {
      await serial(async () => {
        if (conflicted.current)
          throw new Error(
            "اطلاعات در پنجره دیگری تغییر کرده؛ صفحه را تازه‌سازی کنید.",
          );
        const before = lastProfile.current,
          snapshot: Profile = {
            ...before,
            avatar: serverAvatar,
            catalog: cleanCatalogProfile(catalog, value),
          };
        const result = await request<{ version: number }>("/me/profile", {
          method: "PUT",
          body: { profile: snapshot, version: version.current },
        });
        version.current = result.version;
        lastProfile.current = snapshot;
        setProfile((prev) => ({ ...prev, catalog: snapshot.catalog }));
        await deleteRemoved(before, snapshot);
      });
      return true;
    } catch (error) {
      if (error instanceof APIError && error.status === 409)
        conflicted.current = true;
      report(error, "ذخیره نشد: ");
      return false;
    }
  }
  async function saveAccount() {
    if (accountSaving || !accountDirty) return;
    const normalized = { ...account };
    for (const key of [
      "first",
      "last",
      "gender",
      "province",
      "city",
      "email",
      "instagram",
      "imdb",
    ] as const)
      normalized[key] = normalized[key].trim();
    const id = toEn(nid).trim();
    if (!normalized.first || !normalized.last) {
      toast("نام و نام خانوادگی نمی‌تواند خالی باشد", "circle-alert", true);
      return;
    }
    if (id && !/^\d{10}$/.test(id)) {
      toast("کد ملی باید دقیقاً ۱۰ رقم باشد.", "circle-alert", true);
      return;
    }
    setAccountSaving(true);
    try {
      await serial(async () => {
        if (conflicted.current)
          throw new Error(
            "اطلاعات در پنجره دیگری تغییر کرده؛ صفحه را تازه‌سازی کنید.",
          );
        const result = await request<{ version: number }>("/me/account", {
          method: "PUT",
          body: { account: normalized, nid: id, version: version.current },
        });
        version.current = result.version;
        lastProfile.current.nid = id;
        setAccount(normalized);
        setNid(fa(id));
        setAccountDirty(false);
        showSaved("اطلاعات حساب کاربری ذخیره شد");
      });
    } catch (error) {
      if (error instanceof APIError && error.status === 409)
        conflicted.current = true;
      report(error, "ذخیره نشد: ");
    } finally {
      setAccountSaving(false);
    }
  }
  function chooseAvatar(file: File) {
    if (avatarDraft?.url) revoke(avatarDraft.url);
    setAvatarDraft({ file, url: preview(file) });
    setProfileDirty(true);
  }
  function removeAvatar() {
    if (avatarDraft?.url) revoke(avatarDraft.url);
    setAvatarDraft({ file: null });
    setProfileDirty(true);
  }
  function addPhotos(kind: "gallery" | "awards", files: File[]): string[] {
    const limit = kind === "gallery" && me?.plan === "free" ? 5 : 20,
      errors: string[] = [],
      accepted: Media[] = [];
    let room = limit - profile[kind].length;
    for (const file of files) {
      if (
        !(file.type
          ? OK_TYPES.includes(file.type)
          : /\.(jpe?g|png)$/i.test(file.name))
      ) {
        errors.push(
          `«${file.name}» فرمت مجاز ندارد؛ فقط JPG و PNG پذیرفته می‌شود.`,
        );
        continue;
      }
      if (file.size > MAX_FILE) {
        errors.push(`حجم «${file.name}» بیشتر از ۲ مگابایت است.`);
        continue;
      }
      if (room <= 0) {
        errors.push(
          `سقف ${fa(limit)} تصویر پر شده است؛ «${file.name}» اضافه نشد.`,
        );
        continue;
      }
      accepted.push({
        id: -++counter.current,
        url: preview(file),
        name: file.name,
        done: true,
        file,
      });
      room--;
    }
    if (accepted.length) {
      setProfile((prev) => ({ ...prev, [kind]: [...prev[kind], ...accepted] }));
      setProfileDirty(true);
    }
    return errors;
  }
  function removePhoto(kind: "gallery" | "awards", id: number) {
    const item = profile[kind].find((item) => item.id === id);
    if (item?.file) revoke(item.url);
    setProfile((prev) => ({
      ...prev,
      [kind]: prev[kind].filter((item) => item.id !== id),
    }));
    setProfileDirty(true);
  }
  async function saveProfile() {
    if (profileSaving || !profileDirty) return;
    const problem = catalogProblem(profile.catalog);
    if (problem) {
      toast(problem, "circle-alert", true);
      return;
    }
    setProfileSaving(true);
    let committed = false;
    try {
      await serial(async () => {
        if (conflicted.current)
          throw new Error(
            "اطلاعات در پنجره دیگری تغییر کرده؛ صفحه را تازه‌سازی کنید.",
          );
        const snapshot: Profile = {
          ...profile,
          avatar: serverAvatar,
          appearance: { ...profile.appearance },
          profileSaved: { ...profile.profileSaved, biography: true },
          ...(profile.catalog
            ? { catalog: cleanCatalogProfile(catalog, profile.catalog) }
            : {}),
        };
        for (const kind of ["gallery", "awards"] as const) {
          snapshot[kind] = [];
          for (const item of profile[kind]) {
            if (!item.file) {
              snapshot[kind].push(item);
              continue;
            }
            const saved = await upload(item.file, kind);
            snapshot[kind].push(saved);
            setProfile((prev) => ({
              ...prev,
              [kind]: prev[kind].map((media) =>
                media.id === item.id ? saved : media,
              ),
            }));
            revoke(item.url);
          }
        }
        const result = await request<{ version: number }>("/me/profile", {
          method: "PUT",
          body: { profile: snapshot, version: version.current },
        });
        version.current = result.version;
        committed = true;
        const before = lastProfile.current;
        lastProfile.current = snapshot;
        for (const kind of ["gallery", "awards"] as const)
          for (const item of profile[kind]) if (item.file) revoke(item.url);
        setProfile(snapshot);
        await deleteRemoved(before, snapshot);
        if (avatarDraft) {
          let current = "";
          if (avatarDraft.file) {
            const photo = await upload(
              avatarDraft.file,
              "avatar",
              serverAvatar,
            );
            current = photo.url;
          } else if (serverAvatar)
            await request(serverAvatar.replace("/api/v1", ""), {
              method: "DELETE",
            });
          if (avatarDraft.url) revoke(avatarDraft.url);
          setServerAvatar(current);
          lastProfile.current = { ...snapshot, avatar: current };
          setProfile((prev) => ({ ...prev, avatar: current }));
          setAvatarDraft(null);
        }
        setProfileDirty(false);
        showSaved("پروفایل عمومی ذخیره شد");
      });
    } catch (error) {
      if (error instanceof APIError && error.status === 409 && !committed)
        conflicted.current = true;
      report(
        error,
        committed
          ? "اطلاعات پروفایل ذخیره شد؛ ذخیره آواتار انجام نشد: "
          : "ذخیره نشد: ",
      );
    } finally {
      setProfileSaving(false);
    }
  }
  async function toggleTheme() {
    if (themeBusy) return;
    setThemeBusy(true);
    try {
      const prefs = await request<{ theme: Theme }>("/me/preferences", {
        method: "PUT",
        body: { theme: theme === "dark" ? "light" : "dark" },
      });
      setTheme(prefs.theme);
    } catch (error) {
      report(error);
    } finally {
      setThemeBusy(false);
    }
  }
  async function signIn(fields: Record<string, string>, register: boolean) {
    await request("/auth/" + (register ? "register" : "login"), {
      method: "POST",
      body: fields,
    });
    // A new account continues with the profile steps of signup.
    setOnboarding(register);
    await boot();
  }
  async function completePhoneSignIn(registered: boolean) {
    setOnboarding(registered);
    await boot();
  }
  async function signOut() {
    try {
      await queue.current;
      const outcome = await request<{ remoteRevoked?: boolean }>(
        "/auth/logout",
        { method: "POST" },
      );
      setAccountDirty(false);
      setProfileDirty(false);
      setLogoutOpen(false);
      setOnboarding(false);
      setMe(null);
      setPhase("anonymous");
      setTheme("light");
      setAccount(emptyAccount);
      setProfile(normaliseProfile());
      setServerAvatar("");
      setAvatarDraft(null);
      setSpecialties([]);
      setSpecialtyEditor(null);
      setSpecialtyDraft(null);
      if (outcome.remoteRevoked === false)
        toast(
          "از این مرورگر خارج شدید؛ قطع نشست در سرویس مرکزی تأیید نشد.",
          "info",
        );
    } catch (error) {
      report(error);
    }
  }
  async function readNotices(id: number) {
    try {
      await request("/notifications/read", { method: "POST", body: { id } });
      setNotices((prev) =>
        prev.map((notice) =>
          id === 0 || notice.id === id ? { ...notice, u: false } : notice,
        ),
      );
    } catch (error) {
      report(error);
    }
  }
  function rememberSpecialty(record: Specialty) {
    const normalized = normaliseSpecialty(record);
    if (record.status === "submitted") {
      setSpecialties((prev) => [
        ...prev.filter((entry) => entry.id !== record.id),
        normalized,
      ]);
      setSpecialtyDraft(null);
      setSpecialtyEditor(null);
    } else setSpecialtyDraft(normalized);
  }
  return {
    phase,
    catalog,
    catalogUploads,
    trackUpload,
    onboarding,
    finishOnboarding: () => setOnboarding(false),
    editCatalog,
    saveCatalog,
    connectionError,
    boot,
    me,
    account,
    nid,
    profile,
    theme,
    themeBusy,
    toggleTheme,
    accountDirty,
    profileDirty,
    accountSaving,
    profileSaving,
    editAccount,
    editNid,
    editProfile,
    saveAccount,
    saveProfile,
    avatar: avatarDraft
      ? avatarDraft.file
        ? avatarDraft.url!
        : DEFAULT_AVATAR
      : serverAvatar || DEFAULT_AVATAR,
    chooseAvatar,
    removeAvatar,
    addPhotos,
    removePhoto,
    specialties,
    specialtyEditor,
    setSpecialtyEditor,
    preview,
    revoke,
    specialtyDraft,
    setSpecialtyDraft,
    rememberSpecialty,
    notices,
    readNotices,
    toasts,
    saveNotice,
    toast,
    report,
    signIn,
    completePhoneSignIn,
    signOut,
    calendarOpen,
    setCalendarOpen,
    cropFile,
    setCropFile,
    logoutOpen,
    setLogoutOpen,
  };
}
type Application = ReturnType<typeof useApplication>;
const ApplicationContext = createContext<Application | null>(null);
export function AppProvider({
  children,
  initialMe,
}: {
  children: ReactNode;
  initialMe: Me | null;
}) {
  const app = useApplication(initialMe);
  return (
    <ApplicationContext.Provider value={app}>
      {children}
    </ApplicationContext.Provider>
  );
}
export function useApp() {
  const app = useContext(ApplicationContext);
  if (!app) throw new Error("AppProvider is required");
  return app;
}
