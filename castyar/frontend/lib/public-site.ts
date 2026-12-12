export const PUBLIC_LINKS = {
  home: "/",
  talents: "/talents",
  calls: "/casting",
  groups: "/art-groups",
  producers: "/producers",
  academy: "/academy",
  magazine: "/magazine",
  plans: "/membership",
  about: "/about",
  search: "/search",
  login: "/login",
  saved: "/saved",
} as const;
const roots = new Set<string>(Object.values(PUBLIC_LINKS));
export function isPublicPath(path: string) {
  return (
    roots.has(path) ||
    ![
      "dashboard",
      "admin",
      "account",
      "profile",
      "skills",
      "jobs",
      "my-jobs",
      "groups",
      "projects",
      "calls",
      "plans",
      "history",
      "notifications",
    ].includes(path.split("/")[1])
  );
}
export const SITE_TITLES = {
  talents: "هنرمندان و علاقه‌مندان",
  calls: "فراخوان‌های فعال",
  groups: "گروه‌های هنری",
  producers: "برای کارگردان‌ها و تهیه‌کنندگان",
  workshop: "کارگاه‌ها و رویدادها",
  article: "مجله کست‌یار",
  membership: "پلن‌های عضویت",
  about: "درباره کست‌یار",
  search: "جست‌وجو",
  login: "ورود با پیامک",
  saved: "ذخیره‌شده‌ها و رویدادهای من",
};
export function safeSiteNext(raw: string | null) {
  if (
    !raw ||
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    /[\\\u0000-\u001f]/.test(raw)
  )
    return "/dashboard";
  const url = new URL(raw, "https://castyar.invalid");
  return url.origin === "https://castyar.invalid" &&
    !url.pathname.startsWith("/api/") &&
    !url.pathname.startsWith("/login")
    ? url.pathname + url.search + url.hash
    : "/dashboard";
}
export interface SiteMedia {
  galleryName?: string;
  specialtyId?: number | null;
  category?: string;
  id: number;
  name: string;
  url: string;
  type: string;
}
export interface SiteSpecialty {
  years?: number;
  structuredCredits?: string[][];
  interests?: string[];
  bio?: string;
  languages?: string[];
  skills?: string[];
  credits?: string[];
  id: number;
  group: string;
  level: string;
  role?: string;
  roles?: string[];
  resume?: string;
  filters?: Record<string, string[]>;
}
export interface SiteTalent {
  availabilityKnown?: boolean;
  importedProfile?: {
    profileType: string;
    entity: string;
    organization: string;
    specialty: string;
  } | null;
  profile: SiteTalentProfile;
  displayRole?: string;
  displayGroup?: string;
  referencePortfolio?: {
    joined: string;
    group: string;
    img: string;
    langs: string[];
    height: number;
    hair: string;
    eyes: string;
    awards: string[];
    reelImage: string;
    voiceDemo: string;
    galleries: { name: string; images: string[] }[];
    specialties: {
      group: string;
      role: string;
      level: string;
      years: number;
      bio: string;
      skills: string[];
      interests: string[];
      langs: string[];
      credits: string[][];
    }[];
  };
  languages?: string[];
  skills?: string[];
  weeklyViews?: number;
  invites?: number;
  id: string;
  publicHandle?: string;
  name: string;
  city: string;
  gender: string;
  age: number | null;
  plan: string;
  available: boolean;
  headline: string;
  joined: string;
  verified: boolean;
  img: string;
  views: number;
  specialties: SiteSpecialty[];
  bio?: string;
  gallery?: SiteMedia[];
  contactShared?: boolean;
  appearance?: {
    height?: string;
    weight?: string;
    hair?: string;
    eyes?: string;
  };
  instagram?: string;
  imdb?: string;
  memberOf?: {
    id: string;
    publicHandle?: string;
    name: string;
    topic: string;
    city: string;
    cover?: string;
  }[];
}
export interface SiteTalentProfile {
  directingStyle?: string | null;
  workLinks?: { title: string; url: string }[] | null;
  specialtyId: number;
  group: string;
  groupName: string;
  groupIcon: string;
  beginner: boolean;
  levelLabel: string;
  roleLabel: string;
  isDemo: boolean;
  aboutTitle: string;
  bio: string;
  facts: { icon: string; text: string }[];
  labels: Record<string, string>;
  galleries: { name: string; images: SiteMedia[] }[];
  specifications: [string, string][];
  languages: string[];
  skills: string[];
  credits: string[][];
  awards: string[];
  awardMedia: SiteMedia[];
  reels: SiteProfileReel[];
  audio: (SiteMedia & { durationLabel?: string; wave?: number[] })[];
  metrics: { icon: string; label: string; value: number }[];
  weeklyMessage: string;
  memberOf: NonNullable<SiteTalent["memberOf"]>;
  similar: SiteTalent[];
}
export interface SiteProfileReel {
  id: string | number;
  mode: "preview" | "video";
  poster: string;
  url: string;
  durationLabel: string;
  headingDuration: string;
  durationSeconds: number;
  previewSeconds: number;
  requiresLogin: boolean;
  resolveUrl?: string;
}
export interface SiteCall {
  id: number;
  title: string;
  group: string;
  type: string;
  city: string;
  gender: string;
  experience: string;
  image: string;
  intro: string;
  project: string;
  organizer: string;
  remainingDays: number;
  endsAt: string;
  applicants: number;
  views: number;
  ages: string[];
  requirements?: {
    attendance?: boolean;
    fields?: {
      key: string;
      title: string;
      type: string;
      hint: string;
      min: number;
      max: number;
      maxWords: number;
    }[];
  };
}
export interface SiteGroup {
  id: string;
  publicHandle?: string;
  name: string;
  topic: string;
  city: string;
  year: number;
  travel: boolean;
  about: string;
  works: string[];
  cover: string;
  memberCount: number;
  contactShared: boolean;
  gallery?: SiteMedia[];
  members?: {
    id: string;
    publicHandle?: string;
    name: string;
    city: string;
    role: string;
  }[];
}
export interface SiteContent {
  registrationOpen: boolean;
  id: string;
  title: string;
  summary: string;
  image: string;
  startsAt: string | null;
  capacity: number;
  availableSeats: number;
  price: number;
  createdAt: string;
  data: {
    host?: string;
    city?: string;
    type?: string;
    category?: string;
    readMinutes?: number;
    name?: string;
    role?: string;
    text?: string;
    blocks?: { heading?: string; text: string }[];
  };
}
export interface SitePlan {
  discountPercent?: number;
  key: string;
  name: string;
  icon: string;
  desc: string;
  price: number;
  old?: number;
  rec?: boolean;
  feats: [string, boolean | number][];
  entitlements: {
    publicGallery: number;
    canApply: boolean;
    canManageGroups: boolean;
    canManageProjects: boolean;
  };
}
export interface HeroSlide {
  label: string;
  icon: string;
  title: string;
  copy: string;
  img: string;
  sources?: string;
  tone: string;
}
export interface SiteConfig {
  profileGates?: Record<
    "login" | "gold",
    {
      icon: string;
      title: string;
      text: string;
      features: string[];
      primary: { icon: string; label: string };
      secondary: { icon: string; label: string };
    }
  >;
  groups: {
    id: string;
    name: string;
    icon: string;
    count: number;
    roles: string[];
  }[];
  plans: SitePlan[];
  heroSlides: HeroSlide[];
  settings: {
    supportEmail?: string;
    supportPhone?: string;
    instagram?: string;
    telegram?: string;
    youtube?: string;
  };
  paymentAvailable: boolean;
  topics: string[];
  callTypes: { value: string; label: string }[];
  ages: { value: string; label: string }[];
  cities: string[];
  examples: boolean;
}
export interface SiteHome {
  talents: SiteTalent[];
  calls: SiteCall[];
  groups: SiteGroup[];
  articles: SiteContent[];
  events: SiteContent[];
  testimonials: SiteContent[];
  stats: { talents: number; calls: number; groups: number; events: number };
}
export interface SitePage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export type SiteSearchParams = Record<string, string | string[] | undefined>;
export function siteQuery(values: SiteSearchParams) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === "string" && value) q.set(key, value);
  }
  return q.toString();
}
export const siteDetailLink = (kind: string, id: string | number) =>
  (({
    talent: "/talent/",
    call: "/casting/",
    group: "/art-group/",
    workshop: "/academy/",
    article: "/article/",
  })[kind] || "/search?q=") + encodeURIComponent(id);
export const siteNumber = (n: number) =>
  new Intl.NumberFormat("fa-IR").format(n);
export const siteDate = (value: string | null) =>
  value
    ? new Date(value).toLocaleDateString("fa-IR", {
        timeZone: "Asia/Tehran",
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "زمان اعلام می‌شود";
export const SITE_FAQ = [
  [
    "آیا ساخت پروفایل رایگان است؟",
    "بله. با شماره موبایل تأییدشده حساب بسازید و تخصص و نمونه‌کار خود را ثبت کنید. انتشار عمومی به انتخاب شما و تأیید تخصص وابسته است.",
  ],
  [
    "تفاوت پلن‌ها چیست؟",
    "پلن نقره‌ای امکان شرکت در فراخوان‌ها و معرفی گروه هنری را دارد. با پلن طلایی می‌توانید پروژه و فراخوان بسازید و هنرمندان را دعوت کنید.",
  ],
  [
    "آیا اطلاعات تماس من عمومی می‌شود؟",
    "خیر. اشتراک اطلاعات تماس انتخابی است و فقط در صورت رضایت شما، برای برگزارکننده با پلن طلایی فعال نمایش داده می‌شود.",
  ],
  [
    "چطور در فراخوان شرکت کنم؟",
    "فراخوان را باز کنید، با شماره موبایل وارد شوید و درخواست و نمونه‌کار واقعی خود را در پنل ارسال کنید. دعوت مستقیم برگزارکننده نیاز به خرید پلن ندارد.",
  ],
  [
    "اشتراک از چه زمانی محاسبه می‌شود؟",
    "از زمان فعال‌سازی روی سرور. مدت باقی‌مانده در پنل شما نمایش داده می‌شود و پس از انقضا، امکانات همان پلن بسته می‌شوند.",
  ],
];
