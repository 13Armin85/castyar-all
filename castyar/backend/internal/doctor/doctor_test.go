package doctor

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestRunAndReport(t *testing.T) {
	checks := []Check{
		{Name: "Alpha", Target: "a:1", Run: func(context.Context) error { return nil }},
		{Name: "Beta", Run: func(context.Context) error { return errors.New("connection refused\nsecond line") }},
		{Name: "Slow", Run: func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }},
	}
	results := Run(context.Background(), 20*time.Millisecond, checks)

	wantStatus := []Status{StatusPass, StatusFail, StatusFail}
	for i, r := range results {
		if r.Name != checks[i].Name || r.Status != wantStatus[i] {
			t.Errorf("result[%d] = %s/%s, want %s/%s", i, r.Name, r.Status, checks[i].Name, wantStatus[i])
		}
	}
	if !errors.Is(results[2].Err, context.DeadlineExceeded) {
		t.Errorf("slow check err = %v, want deadline exceeded", results[2].Err)
	}
	if Healthy(results) {
		t.Error("Healthy = true with failures")
	}

	var buf bytes.Buffer
	if err := Write(&buf, results); err != nil {
		t.Fatal(err)
	}
	out := buf.String()
	for _, want := range []string{"Alpha:", "PASS", "a:1", "Beta:", "FAIL", "- connection refused", "- second line", "Overall: UNHEALTHY"} {
		if !strings.Contains(out, want) {
			t.Errorf("report missing %q:\n%s", want, out)
		}
	}
}

func TestHealthy(t *testing.T) {
	tests := []struct {
		name    string
		results []Result
		want    bool
	}{
		{"all pass", []Result{{Status: StatusPass}, {Status: StatusPass}}, true},
		{"one fail", []Result{{Status: StatusPass}, {Status: StatusFail}}, false},
		{"not run is not healthy", []Result{{Status: StatusPass}, {Status: StatusNotRun}}, false},
		{"empty is not healthy", nil, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := Healthy(tt.results); got != tt.want {
				t.Errorf("Healthy = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestReportHealthy(t *testing.T) {
	var buf bytes.Buffer
	results := append([]Result{{Name: "Configuration", Status: StatusPass}},
		Run(context.Background(), time.Second, []Check{{Name: "X", Run: func(context.Context) error { return nil }}})...)
	if err := Write(&buf, results); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(buf.String(), "Overall: HEALTHY") {
		t.Errorf("unexpected report:\n%s", buf.String())
	}
}

func TestNotRun(t *testing.T) {
	var buf bytes.Buffer
	if err := Write(&buf, NotRun("Redis")); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(buf.String(), "Redis:") || !strings.Contains(buf.String(), "NOT RUN") {
		t.Errorf("unexpected report:\n%s", buf.String())
	}
}
