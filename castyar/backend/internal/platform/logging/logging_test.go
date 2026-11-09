package logging

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestJSONFormatAndRedaction(t *testing.T) {
	var buf bytes.Buffer
	logger := New(&buf, Options{Level: slog.LevelInfo, Format: FormatJSON})
	logger.Info("connected", "db_password", "hunter2", "Authorization", "Bearer x", "host", "db")

	var rec map[string]any
	if err := json.Unmarshal(buf.Bytes(), &rec); err != nil {
		t.Fatalf("output is not JSON: %v\n%s", err, buf.String())
	}
	if rec["msg"] != "connected" || rec["level"] != "INFO" || rec["host"] != "db" {
		t.Errorf("unexpected record: %v", rec)
	}
	for _, k := range []string{"db_password", "Authorization"} {
		if rec[k] != redacted {
			t.Errorf("%s = %v, want redacted", k, rec[k])
		}
	}
	ts, ok := rec["time"].(string)
	if !ok {
		t.Fatalf("missing time: %v", rec)
	}
	parsed, err := time.Parse(time.RFC3339Nano, ts)
	if err != nil || parsed.Location() != time.UTC {
		t.Errorf("time %q is not RFC3339 UTC (err=%v)", ts, err)
	}
}

func TestLevelFiltering(t *testing.T) {
	tests := []struct {
		level    slog.Level
		wantInfo bool
		wantWarn bool
	}{
		{slog.LevelDebug, true, true},
		{slog.LevelInfo, true, true},
		{slog.LevelWarn, false, true},
		{slog.LevelError, false, false},
	}
	for _, tt := range tests {
		t.Run(tt.level.String(), func(t *testing.T) {
			var buf bytes.Buffer
			logger := New(&buf, Options{Level: tt.level, Format: FormatText})
			logger.Info("info-line")
			logger.Warn("warn-line")
			out := buf.String()
			if got := strings.Contains(out, "info-line"); got != tt.wantInfo {
				t.Errorf("info logged = %v, want %v", got, tt.wantInfo)
			}
			if got := strings.Contains(out, "warn-line"); got != tt.wantWarn {
				t.Errorf("warn logged = %v, want %v", got, tt.wantWarn)
			}
		})
	}
}

func TestTextFormatRedactsNestedGroups(t *testing.T) {
	var buf bytes.Buffer
	logger := New(&buf, Options{Format: FormatText})
	logger.Info("x", slog.Group("redis", slog.String("password", "hunter2"), slog.String("addr", "r:6379")))
	out := buf.String()
	if strings.Contains(out, "hunter2") || !strings.Contains(out, "redis.addr=r:6379") {
		t.Errorf("unexpected output: %s", out)
	}
}
