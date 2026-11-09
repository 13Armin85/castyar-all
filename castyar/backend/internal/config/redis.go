package config

import (
	"fmt"
	"net"
	"time"
)

// Redis holds Redis connection settings.
type Redis struct {
	Addr           string
	Password       Secret
	DB             int
	PoolSize       int
	ConnectTimeout time.Duration
}

func parseRedis(p *parser, env Environment) Redis {
	r := Redis{
		Addr:           p.str("REDIS_ADDR", "localhost:6379"),
		Password:       Secret(p.str("REDIS_PASSWORD", "")),
		DB:             p.integer("REDIS_DB", 0, 0, 15),
		PoolSize:       p.integer("REDIS_POOL_SIZE", 10, 1, 1000),
		ConnectTimeout: p.duration("REDIS_CONNECT_TIMEOUT", 5*time.Second, 100*time.Millisecond, 2*time.Minute),
	}
	if _, port, err := net.SplitHostPort(r.Addr); err != nil || port == "" {
		p.fail("REDIS_ADDR", "must be host:port")
	}
	if env == EnvProduction && !r.Password.IsSet() {
		p.fail("REDIS_PASSWORD", "is required in production")
	}
	rejectDevSecret(p, env, "REDIS_PASSWORD", r.Password)
	return r
}

// String redacts credentials when the struct is printed.
func (r Redis) String() string {
	return fmt.Sprintf("Redis{addr=%s db=%d pool_size=%d}", r.Addr, r.DB, r.PoolSize)
}
