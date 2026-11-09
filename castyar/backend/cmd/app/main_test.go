package main

import (
	"bytes"
	"errors"
	"strings"
	"testing"
)

func TestRunWithoutInfrastructure(t *testing.T) {
	tests := []struct {
		name      string
		args      []string
		wantUsage bool
		wantOut   string
	}{
		{"no command", nil, true, ""},
		{"unknown command", []string{"unknown"}, true, ""},
		{"serve with arguments", []string{"serve", "invalid"}, true, ""},
		{"init with arguments", []string{"init", "invalid"}, true, ""},
		{"help", []string{"help"}, false, "migrate up"},
		{"version", []string{"version"}, false, "dev"},
		{"create without name", []string{"migrate", "create"}, true, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var out, errOut bytes.Buffer
			err := run(tt.args, &out, &errOut)
			if got := errors.Is(err, errUsage); got != tt.wantUsage {
				t.Fatalf("usage error = %v (err=%v), want %v", got, err, tt.wantUsage)
			}
			if !tt.wantUsage && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if !strings.Contains(out.String(), tt.wantOut) {
				t.Errorf("stdout %q does not contain %q", out.String(), tt.wantOut)
			}
		})
	}
}
