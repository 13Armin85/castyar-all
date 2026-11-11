// Package config loads and validates application configuration from
// environment variables.
//
// Configuration is split into sections (App, Database, Redis, Storage).
// Load reads and validates all of them; LoadApp reads only the App section,
// for commands that need logging and lifecycle settings but no
// infrastructure. New sections can be added later without affecting
// existing commands.
package config

import (
	"fmt"
	"log/slog"
	"net"
	"strconv"
	"strings"
	"time"
)

// Environment is the deployment environment the process runs in. It drives
// environment-specific validation (for example, TLS requirements in
// production) and logging defaults.
type Environment string

const (
	EnvDevelopment Environment = "development"
	EnvTest        Environment = "test"
	EnvProduction  Environment = "production"
)

const (
	ModeCLI = "cli"
	ModeAPI = "api"
)

// Log formats.
const (
	LogFormatJSON = "json"
	LogFormatText = "text"
)

// Config is the complete validated configuration.
type Config struct {
	App        App
	Database   Database
	Redis      Redis
	Storage    Storage
	HTTP       HTTP
	Identity   Identity
	PhoneAuth  bool
	PhoneUI    bool
	SharedAuth SharedAuth
}

type SharedAuth struct {
	BaseURL  string
	AppID    string
	AppKey   Secret
	VaultKey Secret
}

// HTTP contains the server's listening address.
type HTTP struct {
	Addr         string
	CookieSecure bool
	ProxyToken   Secret
}

// App contains process-wide settings.
type App struct {
	Name            string
	Env             Environment
	Mode            string
	LogLevel        slog.Level
	LogFormat       string
	ShutdownTimeout time.Duration
	// ConnectAttempts bounds how many times infrastructure connections are
	// attempted at startup (with exponential backoff) before giving up.
	ConnectAttempts int
}

// IsProduction reports whether the process runs in the production environment.
func (a App) IsProduction() bool { return a.Env == EnvProduction }

// Load reads and validates the full configuration.
func Load(lookup Lookup) (Config, error) {
	p := &parser{lookup: lookup}
	app := parseApp(p)
	cfg := Config{
		App:      app,
		Database: parseDatabase(p, app.Env),
		Redis:    parseRedis(p, app.Env),
		Storage:  parseStorage(p, app.Env),
		HTTP:     parseHTTP(p),
		Identity: parseIdentity(p, app.Env),
	}
	cfg.HTTP.CookieSecure = p.boolean("COOKIE_SECURE", app.IsProduction())
	cfg.PhoneAuth = p.boolean("AUTH_PHONE_ONLY", false)
	cfg.PhoneUI = p.boolean("AUTH_PHONE_UI", false) || cfg.PhoneAuth
	cfg.SharedAuth = SharedAuth{BaseURL: p.str("IDENTITY_BASE_URL", ""), AppID: p.str("IDENTITY_APP_ID", ""), AppKey: Secret(p.str("IDENTITY_APP_KEY", "")), VaultKey: Secret(p.str("IDENTITY_TOKEN_VAULT_KEY", ""))}
	if cfg.SharedAuth.BaseURL != "" {
		if !cfg.SharedAuth.AppKey.IsSet() || !cfg.SharedAuth.VaultKey.IsSet() || cfg.SharedAuth.AppID == "" {
			p.fail("IDENTITY_BASE_URL", "requires dedicated app credentials and token vault key")
		}
		cfg.PhoneAuth, cfg.PhoneUI = true, true
	}
	if app.IsProduction() && !cfg.HTTP.CookieSecure {
		p.fail("COOKIE_SECURE", "must be true in production")
	}
	cfg.HTTP.ProxyToken = Secret(p.str("INTERNAL_PROXY_TOKEN", ""))
	if cfg.HTTP.ProxyToken.IsSet() && len(cfg.HTTP.ProxyToken.Reveal()) < 32 {
		p.fail("INTERNAL_PROXY_TOKEN", "must contain at least 32 characters")
	}
	if err := p.err(); err != nil {
		return Config{}, fmt.Errorf("invalid configuration: %w", err)
	}
	return cfg, nil
}

// LoadApp reads and validates only the App section.
func LoadApp(lookup Lookup) (App, error) {
	p := &parser{lookup: lookup}
	app := parseApp(p)
	if err := p.err(); err != nil {
		return App{}, fmt.Errorf("invalid configuration: %w", err)
	}
	return app, nil
}

func parseApp(p *parser) App {
	// APP_ENV has no default: an unset value must never silently select the
	// relaxed development rules on a production host.
	var env Environment
	if p.isSet("APP_ENV") {
		env = Environment(p.oneOf("APP_ENV", "", string(EnvDevelopment), string(EnvTest), string(EnvProduction)))
	} else {
		p.fail("APP_ENV", "is required (development, test or production)")
	}

	defaultFormat := LogFormatText
	if env == EnvProduction {
		defaultFormat = LogFormatJSON
	}

	app := App{
		Name:            p.str("APP_NAME", "castyar-backend"),
		Env:             env,
		Mode:            parseMode(p),
		LogLevel:        parseLogLevel(p),
		LogFormat:       p.oneOf("LOG_FORMAT", defaultFormat, LogFormatJSON, LogFormatText),
		ShutdownTimeout: p.duration("SHUTDOWN_TIMEOUT", 10*time.Second, time.Second, 5*time.Minute),
		ConnectAttempts: p.integer("STARTUP_CONNECT_ATTEMPTS", 5, 1, 20),
	}
	if strings.ContainsAny(app.Name, " \t\r\n") {
		p.fail("APP_NAME", "must not contain whitespace")
	}
	return app
}

func parseMode(p *parser) string {
	return p.oneOf("APP_MODE", ModeCLI, ModeCLI, ModeAPI)
}

func parseHTTP(p *parser) HTTP {
	h := HTTP{Addr: p.str("HTTP_ADDR", "0.0.0.0:8080")}
	_, port, err := net.SplitHostPort(h.Addr)
	n, portErr := strconv.Atoi(port)
	if err != nil || portErr != nil || n < 1 || n > 65535 {
		p.fail("HTTP_ADDR", "must be host:port with a port between 1 and 65535")
	}
	return h
}

func parseLogLevel(p *parser) slog.Level {
	switch p.oneOf("LOG_LEVEL", "info", "debug", "info", "warn", "error") {
	case "debug":
		return slog.LevelDebug
	case "warn":
		return slog.LevelWarn
	case "error":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}

// devOnlyMarkers identify placeholder credentials shipped in .env.example.
// Production refuses any secret containing one of them.
var devOnlyMarkers = []string{"dev-only", "change-me"}

func rejectDevSecret(p *parser, env Environment, key string, s Secret) {
	if env != EnvProduction {
		return
	}
	lower := strings.ToLower(s.Reveal())
	for _, m := range devOnlyMarkers {
		if strings.Contains(lower, m) {
			p.fail(key, "contains a development placeholder and must not be used in production")
			return
		}
	}
}
