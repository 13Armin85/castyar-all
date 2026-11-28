import { normaliseCatalogProfile, type CatalogProfile } from "./catalog";
import type { Entitlements, PlanID } from "./membership";
import type { SpecialtyTaxonomy } from "./specialty-taxonomy";
export type Theme = "light" | "dark";
export interface Birth {
  y: number;
  m: number;
  d: number;
}
export interface Account {
  first: string;
  last: string;
  gender: string;
  birth: Birth | null;
  province: string;
  city: string;
  email: string;
  instagram: string;
  imdb: string;
}
export interface Media {
  projectTitle?: string;
  id: number;
  name: string;
  url: string;
  done: boolean;
  file?: File;
}
export interface Appearance {
  height: string;
  weight: string;
  hair: string;
  eyes: string;
}
export interface SavedFields {
  specialAppearance: boolean;
  biography: boolean;
  otherLang: boolean;
}
export interface Profile {
  avatar: string;
  langs: string[];
  otherLang: string;
  appearance: Appearance;
  personalSkills: string[];
  specialAppearanceStatus: string;
  specialAppearance: string;
  biography: string;
  profileSaved: SavedFields;
  awards: Media[];
  gallery: Media[];
  nid: string;
  /** Answers to the catalog API; present on the public profile only. */
  catalog?: CatalogProfile;
}
export interface Specialty {
  version?: number;
  taxonomy?: SpecialtyTaxonomy;
  /** Per-specialty answers from the catalog APIs, independent of public profile. */
  catalog?: CatalogProfile;
  reviewStatus?: "review" | "active" | "revision" | "rejected";
  id: number;
  group: string;
  roles: string[];
  step: number;
  saved: boolean;
  actor: Profile;
  abilities: string[];
  experience: string;
  experiences: string[];
  resume: string;
  resumeSaved: boolean;
  travel: string;
  images: Media[];
  videos: Media[];
  status: "draft" | "submitted";
  /** Schema choices of the group, keyed by section position. */
  filters: Record<string, string[]>;
}
export interface Notice {
  createdAt?: string;
  href?: string;
  id: number;
  t: string;
  u: boolean;
  s: string;
  i: string;
  tone: string;
}
export interface Me {
  profileId?: number;
  ownerProfileId?: number;
  profiles?: {
    id: number;
    handle: string;
    name: string;
    primary: boolean;
    profileType: string;
    status: string;
  }[];
  handle?: string;
  account: Account;
  profile: Profile;
  version: number;
  plan: PlanID | "expired";
  previousPlan?: PlanID;
  planExpiresAt?: string | null;
  planRemainingDays?: number | null;
  entitlements?: Entitlements;
  loginEmail: string;
  loginPhone?: string;
  userId: string;
  nidOk: boolean;
  preferences: { theme: Theme };
}
export const emptyAccount: Account = {
  first: "",
  last: "",
  gender: "",
  birth: null,
  province: "",
  city: "",
  email: "",
  instagram: "",
  imdb: "",
};
export function normaliseProfile(input: Partial<Profile> = {}): Profile {
  return {
    avatar: "",
    otherLang: "",
    specialAppearanceStatus: "no",
    specialAppearance: "",
    biography: "",
    nid: "",
    ...input,
    ...(input.catalog
      ? { catalog: normaliseCatalogProfile(input.catalog) }
      : {}),
    appearance: {
      height: "",
      weight: "",
      hair: "",
      eyes: "",
      ...input.appearance,
    },
    profileSaved: {
      specialAppearance: false,
      biography: false,
      otherLang: false,
      ...input.profileSaved,
    },
    gallery: input.gallery || [],
    awards: input.awards || [],
    langs: input.langs || ["فارسی"],
    personalSkills: input.personalSkills || [],
  };
}
export function normaliseSpecialty(input: Specialty): Specialty {
  return {
    ...input,
    ...(input.catalog
      ? { catalog: normaliseCatalogProfile(input.catalog) }
      : {}),
    actor: normaliseProfile(input.actor),
    roles: input.roles || [],
    filters: input.filters || {},
    abilities: input.abilities || [],
    experiences: input.experiences || [],
    images: input.images || [],
    videos: input.videos || [],
  };
}
