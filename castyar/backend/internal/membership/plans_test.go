package membership

import "testing"

func TestReferenceEntitlements(t *testing.T) {
	free := For("free")
	if free.Specialties == nil || *free.Specialties != 1 || free.SpecialtyRoles == nil || *free.SpecialtyRoles != 1 || free.SpecialtyImages != 5 || free.SpecialtyVideos == nil || *free.SpecialtyVideos != 1 || free.PublicGallery != 5 || free.Awards != 20 || free.CanApply || free.CanManageProjects || free.CanManageGroups {
		t.Fatal("free entitlements differ from the reference")
	}
	for _, id := range []string{"silver", "gold"} {
		p := For(id)
		if p.Specialties != nil || p.SpecialtyRoles != nil || p.SpecialtyImages != 20 || p.SpecialtyVideos != nil || p.PublicGallery != 20 || p.Awards != 20 || !p.CanApply || p.CanManageProjects != (id == "gold") || !p.CanManageGroups {
			t.Fatalf("%s entitlements differ from reference", id)
		}
		if Exceeded(p.Specialties, 1000) || Exceeded(p.SpecialtyVideos, 1000) {
			t.Fatal("invented a paid-plan count limit")
		}
	}
	for _, id := range []string{"", "bronze", "admin", "GOLD", "expired"} {
		if _, ok := Get(id); ok || For(id).CanApply {
			t.Fatalf("unsupported plan granted access: %q", id)
		}
	}
}
