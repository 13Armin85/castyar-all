export type PlanID = "free" | "silver" | "gold";
export interface Entitlements {
  id: PlanID;
  name: string;
  specialties: number | null;
  specialtyRoles: number | null;
  specialtyImages: number;
  specialtyVideos: number | null;
  publicGallery: number;
  awards: number;
  canApply: boolean;
  canManageProjects: boolean;
  canManageGroups: boolean;
}

// Conservative fallback while the server snapshot is loading. Paid access is
// always supplied by the authenticated /me response, never a browser selector.
export const FREE_ENTITLEMENTS: Entitlements = {
  id: "free",
  name: "پلن رایگان",
  specialties: 1,
  specialtyRoles: 1,
  specialtyImages: 5,
  specialtyVideos: 1,
  publicGallery: 5,
  awards: 20,
  canApply: false,
  canManageProjects: false,
  canManageGroups: false,
};
