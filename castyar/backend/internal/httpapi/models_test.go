package httpapi

import (
	"bytes"
	"context"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestProfileLimitsAndIdentity(t *testing.T) {
	p := Profile{Gallery: make([]Media, 6)}
	if validateProfile(p, "free") == nil {
		t.Fatal("free account accepted six gallery images")
	}
	if err := validateProfile(p, "gold"); err != nil {
		t.Fatal(err)
	}
	p.Gallery = nil
	p.NID = "not-an-id"
	if validateProfile(p, "free") == nil {
		t.Fatal("invalid national ID accepted")
	}
}

func TestSpecialtyRequiresCompleteSubmission(t *testing.T) {
	s := Specialty{Group: "acting", Step: 1}
	if err := validateSpecialty(s, false, "free"); err != nil {
		t.Fatal(err)
	}
	if validateSpecialty(s, true, "free") == nil {
		t.Fatal("incomplete specialty submitted")
	}
}

func TestSpecialtyMediaPlanBoundaries(t *testing.T) {
	for _, plan := range []string{"free", "silver", "gold", "unknown"} {
		images, videos := 5, 1
		if plan == "silver" || plan == "gold" {
			images, videos = 20, 6 // Paid videos must exceed the old arbitrary five.
		}
		s := Specialty{Group: "acting", Step: 4, Images: make([]Media, images), Videos: make([]Media, videos)}
		if err := validateSpecialty(s, false, plan); err != nil {
			t.Fatalf("%s valid boundary: %v", plan, err)
		}
		s.Images = append(s.Images, Media{})
		if validateSpecialty(s, false, plan) == nil {
			t.Fatalf("%s accepted too many images", plan)
		}
		if plan == "free" || plan == "unknown" {
			s.Images = nil
			s.Videos = append(s.Videos, Media{})
			if validateSpecialty(s, false, plan) == nil {
				t.Fatalf("%s accepted two videos", plan)
			}
		}
	}
}

func TestMediaRejectsSpoofedContent(t *testing.T) {
	if _, err := mediaType([]byte("<script>alert(1)</script>"), false); err == nil {
		t.Fatal("HTML accepted as image")
	}
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	if kind, err := mediaType(b.Bytes(), false); err != nil || kind != "image/png" {
		t.Fatalf("valid PNG: %q, %v", kind, err)
	}
	if _, err := mediaType(b.Bytes(), true); err == nil {
		t.Fatal("image accepted as video")
	}
	if _, err := mediaType(b.Bytes()[:40], false); err == nil {
		t.Fatal("truncated PNG accepted")
	}
}

func TestBrowserRequestsRejectCrossOriginWrites(t *testing.T) {
	h := browserRequests(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) }))
	for _, tt := range []struct {
		origin, header string
		status         int
	}{{"https://evil.example", "Castyar", 403}, {"", "", 403}, {"http://example.com", "Castyar", 204}, {"", "Castyar", 204}} {
		r := httptest.NewRequestWithContext(context.Background(), http.MethodPost, "http://example.com/api/v1/me", nil)
		r.Header.Set("Origin", tt.origin)
		r.Header.Set("X-Requested-With", tt.header)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != tt.status {
			t.Fatalf("origin %q: %d, want %d", tt.origin, w.Code, tt.status)
		}
	}
}
