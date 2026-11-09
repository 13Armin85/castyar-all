package config

import (
	"net"
	"strings"
	"time"
)

type Identity struct {
	Address    string
	ServiceID  string
	Token      Secret
	TLS        bool
	CAFile     string
	ServerName string
	Timeout    time.Duration
}

func parseIdentity(p *parser, environment Environment) Identity {
	c := Identity{Address: p.str("IDENTITY_ADDR", "127.0.0.1:15051"), ServiceID: p.str("IDENTITY_SERVICE_ID", "castyar"), Token: Secret(p.str("IDENTITY_SERVICE_TOKEN", "identity-dev-only-castyar-token")), TLS: p.boolean("IDENTITY_TLS", false), CAFile: p.str("IDENTITY_CA_FILE", ""), ServerName: p.str("IDENTITY_SERVER_NAME", ""), Timeout: p.duration("IDENTITY_TIMEOUT", 5*time.Second, 100*time.Millisecond, 30*time.Second)}
	if _, _, err := net.SplitHostPort(c.Address); err != nil {
		p.fail("IDENTITY_ADDR", "must be host:port")
	}
	if environment == EnvProduction {
		if !c.TLS {
			p.fail("IDENTITY_TLS", "must be enabled in production")
		}
		if len(c.Token.Reveal()) < 32 || strings.Contains(strings.ToLower(c.Token.Reveal()), "dev-only") || strings.Contains(strings.ToLower(c.Token.Reveal()), "change-me") {
			p.fail("IDENTITY_SERVICE_TOKEN", "must be a strong non-placeholder secret")
		}
	}
	return c
}
