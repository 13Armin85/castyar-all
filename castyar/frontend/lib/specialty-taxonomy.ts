export interface SpecialtyCategory {
  id: number;
  nameFa: string;
  nameEn: string;
  slug: string;
  parentId: number | null;
  rootId: number;
  description: string;
  sortOrder: number;
  isActive: boolean;
  group: string;
  path: string[];
  pathIds: number[];
  pathSlugs: string[];
  children?: SpecialtyCategory[];
}
export interface SpecialtyTaxonomy {
  categoryIds: number[];
  categories: SpecialtyCategory[];
  artisticBio: string;
  directingStyle: string;
  portfolio: string;
  awards: string;
  workLinks: { title: string; url: string }[];
}
export function emptyTaxonomy(): SpecialtyTaxonomy {
  return {
    categoryIds: [],
    categories: [],
    artisticBio: "",
    directingStyle: "",
    portfolio: "",
    awards: "",
    workLinks: [],
  };
}
export function validWorkURL(value: string) {
  try {
    const u = new URL(value);
    return (
      /^(https?:)$/.test(u.protocol) &&
      !!u.hostname &&
      !u.username &&
      !u.password &&
      !/[\x00-\x20\x7f]/.test(value)
    );
  } catch {
    return false;
  }
}
export const categoryPath = (c: SpecialtyCategory) => c.path.join(" ← ");
