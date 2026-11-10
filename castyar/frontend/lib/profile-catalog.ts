import type { Birth, Media } from "./types";
export interface CatalogOption {
  value: string;
  label: string;
}
export interface CatalogField {
  key: string;
  label: string;
  type:
    | "text"
    | "textarea"
    | "rich_text"
    | "select"
    | "multiselect"
    | "number"
    | "date"
    | "json"
    | "list"
    | "gallery"
    | "video_gallery"
    | "file";
  options: {
    items?: CatalogOption[];
    multiple?: boolean;
    max?: number;
    accepted?: string | string[];
    item_label?: string;
  } | null;
  is_required: boolean;
  sort_order: number;
}
export interface CatalogSubtype {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  fields: CatalogField[];
}
export interface ProfileType {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  fields: CatalogField[];
  subtypes: CatalogSubtype[];
}
export interface SpecialtyGroup {
  id: string;
  icon: string;
  label: string;
  jobs: string[];
  profile_type_slug: string;
  schema: { title: string; items: string[] }[];
}
export interface ProfileCatalog {
  profileTypes: ProfileType[];
  groups: SpecialtyGroup[];
}
export interface ProfessionalProfile {
  typeId: number;
  subtypeIds: number[];
  fields: Record<string, unknown>;
  status: "draft" | "complete";
}
export function emptyProfessional(typeId = 1): ProfessionalProfile {
  return { typeId, subtypeIds: [], fields: {}, status: "draft" };
}
export function missingRequired(type: ProfileType, p: ProfessionalProfile) {
  return type.fields.filter((f) => {
    const v = p.fields[f.key];
    return (
      f.is_required &&
      (v === undefined ||
        v === null ||
        v === "" ||
        (typeof v === "string" && !v.trim()) ||
        (Array.isArray(v) && v.length === 0))
    );
  });
}
export function fieldFiles(p: ProfessionalProfile | undefined): Media[] {
  return Object.values(p?.fields || {}).flatMap((v) =>
    Array.isArray(v)
      ? v.filter(
          (m): m is Media =>
            !!m &&
            typeof m === "object" &&
            typeof m.id === "number" &&
            typeof m.url === "string",
        )
      : [],
  );
}
export type CatalogBirth = Birth;
