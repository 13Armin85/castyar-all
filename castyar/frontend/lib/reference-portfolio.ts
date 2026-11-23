import type { SiteTalent, SiteMedia } from "./public-site";
export const canonicalReferenceGroup = (id: string) =>
  id === "camera" ? "image" : id === "manager" ? "talent_agent" : id;
export function completeReferencePortfolio(t: SiteTalent): SiteTalent {
  const p = t.referencePortfolio;
  if (!p) return t;
  let id = -1;
  const gallery: SiteMedia[] = p.galleries.flatMap((g, i) =>
    g.images.map((url) => ({
      id: id--,
      url,
      name: g.name,
      type: "image/webp",
      category: i === 0 ? "general" : "images",
      galleryName: g.name,
    })),
  );
  if (p.voiceDemo)
    gallery.push({
      id: id--,
      url: p.voiceDemo,
      name: "نمونه صدا",
      type: "audio/mpeg",
      category: "voice",
    });
  return {
    ...t,
    img: p.img,
    languages: p.langs,
    appearance: { height: String(p.height || ""), hair: p.hair, eyes: p.eyes },
    gallery,
    specialties: t.specialties.map((s) => {
      const ref = p.specialties.find(
        (x) => canonicalReferenceGroup(x.group) === s.group,
      );
      return ref
        ? {
            ...s,
            roles: [ref.role],
            role: ref.role,
            level: ref.level,
            years: ref.years,
            bio: ref.bio,
            skills: ref.skills,
            interests: ref.interests,
            languages: ref.langs?.length ? ref.langs : p.langs,
            structuredCredits: ref.credits,
            resume: "",
            credits: ref.credits.map((c) => c[1] || ""),
          }
        : s;
    }),
  };
}
