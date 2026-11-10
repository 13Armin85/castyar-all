import { emptyProfessional, type ProfessionalProfile } from "./profile-catalog";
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
  professional?: ProfessionalProfile;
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
}
export interface Specialty {
  schemaAnswers?: Record<string, string[]>;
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
}
export interface Notice {
  id: number;
  t: string;
  u: boolean;
  s: string;
  i: string;
  tone: string;
}
export interface Me {
  account: Account;
  profile: Profile;
  version: number;
  plan: "free" | "silver" | "gold";
  loginEmail: string;
  userId: string;
  nidOk: false;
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
    professional: input.professional || emptyProfessional(),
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
    actor: normaliseProfile(input.actor),
    roles: input.roles || [],
    schemaAnswers: input.schemaAnswers || {},
    abilities: input.abilities || [],
    experiences: input.experiences || [],
    images: input.images || [],
    videos: input.videos || [],
  };
}
