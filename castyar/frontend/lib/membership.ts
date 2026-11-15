import type { Me } from "./types";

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
export const PLAN_DAY_MS = 24 * 60 * 60 * 1000;

// Keep a dated subscription current even while the page stays open or offline.
// The API still checks the stored expiry independently on every protected action.
export function membershipAt(me: Me, now = Date.now()): Me {
  if (me.plan === "free" || !me.planExpiresAt) return me;
  const expiry = Date.parse(me.planExpiresAt);
  if (!Number.isFinite(expiry)) return me;
  const days =
    me.plan === "expired"
      ? 0
      : Math.max(0, Math.ceil((expiry - now) / PLAN_DAY_MS));
  if (days === 0 && me.plan !== "expired") {
    return {
      ...me,
      previousPlan: me.plan,
      plan: "expired",
      planRemainingDays: 0,
      entitlements: FREE_ENTITLEMENTS,
    };
  }
  return me.planRemainingDays === days
    ? me
    : { ...me, planRemainingDays: days };
}
