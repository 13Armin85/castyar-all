package httpapi

import (
	"strings"
	"testing"
)

func TestNationalIDChecksum(t *testing.T) {
	for _, n := range []string{"", "123", "0000000000", "1111111111", "0010007701", "001000770x"} {
		if validNationalID(n) {
			t.Fatalf("invalid ID accepted: %q", n)
		}
	}
	if !validNationalID("0010007709") {
		t.Fatal("leading-zero national ID rejected")
	}
}

func TestShahkarResultFailsClosed(t *testing.T) {
	for _, tc := range []struct {
		body           string
		matched, valid bool
	}{
		{`{"success":true,"data":true}`, true, true},
		{`{"success":true,"data":false}`, false, true},
		{`{"success":false,"data":true}`, false, false},
		{`{"success":true,"data":null}`, false, false},
		{`{"success":true}`, false, false},
		{`{"data":true}`, false, false},
		{`{"success":true,"data":"true"}`, false, false},
		{`{"success":true,"data":true} {}`, false, false},
		{`<html>failed</html>`, false, false},
	} {
		m, v := shahkarResult(strings.NewReader(tc.body))
		if m != tc.matched || v != tc.valid {
			t.Fatalf("body %s: got %v,%v", tc.body, m, v)
		}
	}
}

func TestIdentityPhone(t *testing.T) {
	for _, p := range []string{"09120000000", "+989120000000", "00989120000000"} {
		if identityPhone(p) != "09120000000" {
			t.Fatal("phone normalization failed")
		}
	}
}
