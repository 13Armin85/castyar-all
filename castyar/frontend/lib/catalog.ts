import { request } from "./api";
import type { Media } from "./types";

// Shapes returned by GET /catalog/profile-types and /catalog/specialty-groups.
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
    | "date"
    | "number"
    | "select"
    | "multiselect"
    | "list"
    | "json"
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
export interface Catalog {
  types: ProfileType[];
  groups: SpecialtyGroup[];
}

// The user's answers, stored on the public profile.
export interface CatalogProfile {
  typeId: number;
  subtypeIds: number[];
  fields: Record<string, unknown>;
  groupId: string;
  jobs: string[];
  filters: Record<string, string[]>;
}

export const LABEL_PREFIX = "__LABEL__:";

export async function loadCatalog(): Promise<Catalog> {
  const [types, groups] = await Promise.all([
    request<ProfileType[]>("/catalog/profile-types"),
    request<{ data: SpecialtyGroup[] }>("/catalog/specialty-groups"),
  ]);
  return { types, groups: groups.data };
}

export function emptyCatalogProfile(): CatalogProfile {
  return {
    typeId: 0,
    subtypeIds: [],
    fields: {},
    groupId: "",
    jobs: [],
    filters: {},
  };
}

export function normaliseCatalogProfile(
  input?: Partial<CatalogProfile> | null,
): CatalogProfile {
  return {
    ...emptyCatalogProfile(),
    ...input,
    subtypeIds: input?.subtypeIds || [],
    fields: input?.fields || {},
    jobs: input?.jobs || [],
    filters: input?.filters || {},
  };
}

/** The type's own fields plus those of the chosen subtypes, in API order. */
export function fieldsOf(type: ProfileType | undefined, subtypeIds: number[]) {
  if (!type) return [];
  const extra = type.subtypes
    .filter((s) => subtypeIds.includes(s.id))
    .flatMap((s) => s.fields);
  return [...type.fields, ...extra].sort((a, b) => a.sort_order - b.sort_order);
}

/** Items of a select; the API leaves some yes/no selects without items. */
export function selectItems(field: CatalogField): CatalogOption[] {
  return field.options?.items?.length
    ? field.options.items
    : [
        { value: "yes", label: "بله" },
        { value: "no", label: "خیر" },
      ];
}

export const isMediaField = (f: CatalogField) =>
  f.type === "gallery" || f.type === "video_gallery" || f.type === "file";

export function mediaLimit(f: CatalogField) {
  return f.options?.max || (f.type === "file" ? 10 : 20);
}

export function accepted(f: CatalogField): string[] {
  if (f.type === "gallery") return ["image/jpeg", "image/png"];
  if (f.type === "video_gallery") return ["video/*"];
  const value = f.options?.accepted;
  if (!value) return ["application/pdf", "image/*", "video/*", "audio/*"];
  return Array.isArray(value) ? value : [value];
}

export function isEmpty(value: unknown) {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return !value.trim();
  if (Array.isArray(value)) return !value.length;
  if (typeof value === "object") return !Object.keys(value).length;
  return false;
}

/** Required fields of the chosen type that are still empty. */
export function missingRequired(catalog: Catalog | null, p: CatalogProfile) {
  const type = catalog?.types.find((t) => t.id === p.typeId);
  return fieldsOf(type, p.subtypeIds).filter(
    (f) => f.is_required && isEmpty(p.fields[f.key]),
  );
}

/** Values the server accepts: only the chosen type's fields, no empties. */
export function cleanCatalogProfile(
  catalog: Catalog | null,
  p: CatalogProfile,
): CatalogProfile {
  const type = catalog?.types.find((t) => t.id === p.typeId),
    keys = new Set(fieldsOf(type, p.subtypeIds).map((f) => f.key)),
    fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(p.fields))
    if (keys.has(key) && !isEmpty(value)) fields[key] = value;
  const filters: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(p.filters))
    if (value.length) filters[key] = value;
  return {
    ...p,
    typeId: type ? p.typeId : 0,
    subtypeIds: type ? p.subtypeIds : [],
    fields,
    groupId: p.groupId,
    jobs: p.groupId ? p.jobs : [],
    filters: p.groupId ? filters : {},
  };
}

/** Uploaded files referenced by catalog fields. */
export function catalogMedia(p: CatalogProfile | undefined): Media[] {
  if (!p) return [];
  return Object.values(p.fields).flatMap((value) =>
    Array.isArray(value)
      ? value.filter(
          (item): item is Media =>
            !!item && typeof item === "object" && "url" in item,
        )
      : [],
  );
}
