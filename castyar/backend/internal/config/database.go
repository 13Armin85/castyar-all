package config

import (
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Database holds PostgreSQL settings.
//
// Precedence: if DATABASE_URL is set it is the single source of connection
// details, and setting any of DB_HOST, DB_PORT, DB_NAME, DB_USER,
// DB_PASSWORD or DB_SSL_MODE at the same time is a configuration error
// (never a silent override). Pool and timeout settings apply in both cases.
type Database struct {
	URL      Secret
	Host     string
	Port     int
	Name     string
	User     string
	Password Secret
	SSLMode  string

	MaxConns       int32
	MinConns       int32
	ConnectTimeout time.Duration
	MigrationsDir  string
}

var sslModes = []string{"disable", "allow", "prefer", "require", "verify-ca", "verify-full"}

// insecureSSLModes may silently fall back to plaintext and are rejected in
// production.
var insecureSSLModes = map[string]bool{"": true, "disable": true, "allow": true, "prefer": true}

var dbDiscreteKeys = []string{"DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD", "DB_SSL_MODE"}

func parseDatabase(p *parser, env Environment) Database {
	db := Database{
		MaxConns:       int32(p.integer("DB_MAX_CONNS", 10, 1, 1000)), //nolint:gosec // bounded above
		MinConns:       int32(p.integer("DB_MIN_CONNS", 0, 0, 1000)),  //nolint:gosec // bounded above
		ConnectTimeout: p.duration("DB_CONNECT_TIMEOUT", 5*time.Second, 100*time.Millisecond, 2*time.Minute),
		MigrationsDir:  p.str("MIGRATIONS_DIR", "migrations"),
	}
	if db.MinConns > db.MaxConns {
		p.fail("DB_MIN_CONNS", "must not exceed DB_MAX_CONNS")
	}

	if raw, ok := p.raw("DATABASE_URL"); ok {
		for _, k := range dbDiscreteKeys {
			if p.isSet(k) {
				p.fail(k, "must not be set together with DATABASE_URL; use one source of connection settings")
			}
		}
		db.URL = Secret(raw)
		db.SSLMode = validateDatabaseURL(p, raw)
	} else {
		db.Host = p.str("DB_HOST", "localhost")
		db.Port = p.integer("DB_PORT", 5432, 1, 65535)
		db.Name = p.required("DB_NAME")
		db.User = p.required("DB_USER")
		db.Password = Secret(p.required("DB_PASSWORD"))
		db.SSLMode = p.oneOf("DB_SSL_MODE", "require", sslModes...)
		rejectDevSecret(p, env, "DB_PASSWORD", db.Password)
	}

	if env == EnvProduction && insecureSSLModes[db.SSLMode] {
		p.fail("DB_SSL_MODE", "must be require, verify-ca or verify-full in production")
	}
	return db
}

// validateDatabaseURL checks the URL shape and returns its sslmode. Error
// messages never include the URL, which carries credentials.
func validateDatabaseURL(p *parser, raw string) string {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Host == "" {
		p.fail("DATABASE_URL", "must be a URL of the form postgres://user:password@host:port/dbname")
		return ""
	}
	mode := u.Query().Get("sslmode")
	if mode != "" && !contains(sslModes, mode) {
		p.fail("DATABASE_URL", "has an unsupported sslmode")
	}
	return mode
}

// ConnString returns the connection string to hand to pgx. It contains the
// password; never log it.
func (d Database) ConnString() string {
	if d.URL.IsSet() {
		return d.URL.Reveal()
	}
	u := url.URL{
		Scheme:   "postgres",
		User:     url.UserPassword(d.User, d.Password.Reveal()),
		Host:     net.JoinHostPort(d.Host, strconv.Itoa(d.Port)),
		Path:     "/" + d.Name,
		RawQuery: url.Values{"sslmode": {d.SSLMode}}.Encode(),
	}
	return u.String()
}

// Target returns a credential-free description (host:port/dbname) suitable
// for logs and diagnostics.
func (d Database) Target() string {
	if d.URL.IsSet() {
		u, err := url.Parse(d.URL.Reveal())
		if err != nil {
			return "(unparseable DATABASE_URL)"
		}
		return u.Host + u.Path
	}
	return net.JoinHostPort(d.Host, strconv.Itoa(d.Port)) + "/" + d.Name
}

// String redacts credentials when the struct is printed.
func (d Database) String() string {
	return fmt.Sprintf("Database{target=%s sslmode=%s max_conns=%d}", d.Target(), d.SSLMode, d.MaxConns)
}

func contains(list []string, v string) bool {
	for _, s := range list {
		if strings.EqualFold(s, v) {
			return true
		}
	}
	return false
}
