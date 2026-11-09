package config

import "log/slog"

// Secret holds a sensitive configuration value such as a password or a
// connection string with embedded credentials.
//
// Its String, GoString and LogValue methods always return a redacted
// placeholder, so a Secret cannot leak through fmt verbs (%v, %+v, %#v) or
// structured logging. Call Reveal only at the point where the raw value is
// handed to a client library.
type Secret string

const redacted = "[REDACTED]"

// Reveal returns the raw secret value.
func (s Secret) Reveal() string { return string(s) }

// IsSet reports whether the secret has a non-empty value.
func (s Secret) IsSet() bool { return s != "" }

// String implements fmt.Stringer.
func (s Secret) String() string {
	if s == "" {
		return ""
	}
	return redacted
}

// GoString implements fmt.GoStringer so %#v is redacted as well.
func (s Secret) GoString() string { return s.String() }

// LogValue implements slog.LogValuer.
func (s Secret) LogValue() slog.Value { return slog.StringValue(s.String()) }
