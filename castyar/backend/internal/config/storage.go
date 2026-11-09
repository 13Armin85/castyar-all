package config

import (
	"fmt"
	"strings"
	"time"
)

// Storage holds S3-compatible object storage settings.
type Storage struct {
	// Endpoint is host[:port] without a scheme. Empty means the provider's
	// default endpoint resolution (for example AWS S3 itself).
	Endpoint       string
	Region         string
	AccessKey      Secret
	SecretKey      Secret
	Bucket         string
	UsePathStyle   bool
	UseTLS         bool
	ConnectTimeout time.Duration
}

func parseStorage(p *parser, env Environment) Storage {
	s := Storage{
		Endpoint:       p.str("S3_ENDPOINT", ""),
		Region:         p.str("S3_REGION", "us-east-1"),
		AccessKey:      Secret(p.required("S3_ACCESS_KEY")),
		SecretKey:      Secret(p.required("S3_SECRET_KEY")),
		Bucket:         p.required("S3_BUCKET"),
		UsePathStyle:   p.boolean("S3_USE_PATH_STYLE", false),
		UseTLS:         p.boolean("S3_USE_TLS", true),
		ConnectTimeout: p.duration("S3_CONNECT_TIMEOUT", 5*time.Second, 100*time.Millisecond, 2*time.Minute),
	}
	if strings.Contains(s.Endpoint, "://") || strings.Contains(s.Endpoint, "/") {
		p.fail("S3_ENDPOINT", "must be host[:port] without scheme or path; use S3_USE_TLS to choose http/https")
	}
	if s.Bucket != "" && !validBucketName(s.Bucket) {
		p.fail("S3_BUCKET", "must be 3-63 characters of lowercase letters, digits, '.' or '-', starting and ending with a letter or digit")
	}
	if env == EnvProduction && !s.UseTLS {
		p.fail("S3_USE_TLS", "must be true in production")
	}
	rejectDevSecret(p, env, "S3_SECRET_KEY", s.SecretKey)
	return s
}

// EndpointURL returns the full endpoint URL, or "" for provider defaults.
func (s Storage) EndpointURL() string {
	if s.Endpoint == "" {
		return ""
	}
	scheme := "https"
	if !s.UseTLS {
		scheme = "http"
	}
	return scheme + "://" + s.Endpoint
}

// Target returns a credential-free description for logs and diagnostics.
func (s Storage) Target() string {
	endpoint := s.EndpointURL()
	if endpoint == "" {
		endpoint = "default endpoint (" + s.Region + ")"
	}
	return endpoint + " bucket=" + s.Bucket
}

// String redacts credentials when the struct is printed.
func (s Storage) String() string {
	return fmt.Sprintf("Storage{%s path_style=%t}", s.Target(), s.UsePathStyle)
}

func validBucketName(name string) bool {
	if len(name) < 3 || len(name) > 63 {
		return false
	}
	for i, r := range name {
		alnum := (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9')
		switch {
		case alnum:
		case (r == '-' || r == '.') && i > 0 && i < len(name)-1:
		default:
			return false
		}
	}
	return !strings.Contains(name, "..")
}
