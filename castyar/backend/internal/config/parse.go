package config

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// FieldError describes a single invalid or missing configuration value.
// It never contains the offending value itself, because the value may be a
// secret.
type FieldError struct {
	Key     string
	Message string
}

func (e *FieldError) Error() string { return e.Key + ": " + e.Message }

// parser reads typed values from a Lookup and accumulates every problem it
// finds, so a single run reports all configuration errors at once instead of
// failing on the first one.
type parser struct {
	lookup Lookup
	errs   []error
}

func (p *parser) fail(key, format string, args ...any) {
	p.errs = append(p.errs, &FieldError{Key: key, Message: fmt.Sprintf(format, args...)})
}

func (p *parser) err() error { return errors.Join(p.errs...) }

// raw returns the trimmed value and whether it is set. Empty values are
// treated as unset so that `KEY=` in an env file falls back to the default.
func (p *parser) raw(key string) (string, bool) {
	v, ok := p.lookup(key)
	if !ok {
		return "", false
	}
	v = strings.TrimSpace(v)
	return v, v != ""
}

func (p *parser) isSet(key string) bool {
	_, ok := p.raw(key)
	return ok
}

func (p *parser) str(key, def string) string {
	if v, ok := p.raw(key); ok {
		return v
	}
	return def
}

func (p *parser) required(key string) string {
	v, ok := p.raw(key)
	if !ok {
		p.fail(key, "is required")
	}
	return v
}

func (p *parser) oneOf(key, def string, allowed ...string) string {
	v := strings.ToLower(p.str(key, def))
	for _, a := range allowed {
		if v == a {
			return v
		}
	}
	p.fail(key, "must be one of [%s]", strings.Join(allowed, ", "))
	return def
}

func (p *parser) integer(key string, def, minimum, maximum int) int {
	v, ok := p.raw(key)
	if !ok {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		p.fail(key, "must be an integer")
		return def
	}
	if n < minimum || n > maximum {
		p.fail(key, "must be between %d and %d", minimum, maximum)
		return def
	}
	return n
}

func (p *parser) boolean(key string, def bool) bool {
	v, ok := p.raw(key)
	if !ok {
		return def
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		p.fail(key, "must be a boolean (true/false)")
		return def
	}
	return b
}

func (p *parser) duration(key string, def, minimum, maximum time.Duration) time.Duration {
	v, ok := p.raw(key)
	if !ok {
		return def
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		p.fail(key, "must be a duration such as 500ms, 5s or 1m")
		return def
	}
	if d < minimum || d > maximum {
		p.fail(key, "must be between %s and %s", minimum, maximum)
		return def
	}
	return d
}
