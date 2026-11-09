// Package logging builds the process logger on top of log/slog.
//
// It adds exactly two things to the standard handlers: UTC timestamps, and
// redaction of attributes whose key looks sensitive (password, secret,
// token, ...). Everything else is plain slog, so callers depend on
// *slog.Logger and never on this package's types.
package logging

import (
	"io"
	"log/slog"
	"strings"
)

// Format selects the handler.
type Format string

const (
	// FormatJSON emits one JSON object per line; intended for production and
	// log shippers.
	FormatJSON Format = "json"
	// FormatText emits human-readable key=value lines for development.
	FormatText Format = "text"
)

// Options configure New.
type Options struct {
	Level  slog.Leveler
	Format Format
}

// New returns a logger writing to w. The caller owns the logger and passes
// it explicitly; New never touches slog.Default.
func New(w io.Writer, opts Options) *slog.Logger {
	level := opts.Level
	if level == nil {
		level = slog.LevelInfo
	}
	handlerOpts := &slog.HandlerOptions{Level: level, ReplaceAttr: replaceAttr}

	var h slog.Handler
	if opts.Format == FormatJSON {
		h = slog.NewJSONHandler(w, handlerOpts)
	} else {
		h = slog.NewTextHandler(w, handlerOpts)
	}
	return slog.New(h)
}

const redacted = "[REDACTED]"

// sensitiveKeyParts are matched case-insensitively as substrings of
// attribute keys.
var sensitiveKeyParts = []string{"password", "passwd", "secret", "token", "authorization", "credential", "dsn", "apikey", "api_key", "access_key"}

func replaceAttr(groups []string, a slog.Attr) slog.Attr {
	if len(groups) == 0 && a.Key == slog.TimeKey && a.Value.Kind() == slog.KindTime {
		return slog.Time(a.Key, a.Value.Time().UTC())
	}
	if isSensitiveKey(a.Key) {
		return slog.String(a.Key, redacted)
	}
	return a
}

func isSensitiveKey(key string) bool {
	k := strings.ToLower(key)
	for _, part := range sensitiveKeyParts {
		if strings.Contains(k, part) {
			return true
		}
	}
	return false
}

// Discard returns a logger that drops everything; useful in tests.
func Discard() *slog.Logger { return slog.New(slog.DiscardHandler) }
