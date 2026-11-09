// Package migrations owns the identity database schema, independently of consumers.
package migrations

import "embed"

//go:embed *.sql
var Files embed.FS
