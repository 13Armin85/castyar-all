package database

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

// MigrationState describes one migration file and whether it is applied.
type MigrationState struct {
	Version   int64
	Source    string
	Applied   bool
	AppliedAt time.Time
}

// Migrator applies goose SQL migrations from a directory.
//
// An empty migrations directory is a valid state (the schema has not been
// designed yet): Up and Down are no-ops and Status returns nothing.
type Migrator struct {
	provider *goose.Provider // nil when there are no migration files
}

// NewMigrator prepares a migrator for the *.sql files in dir. The pool stays
// owned by the caller; Close releases only the migrator's database/sql
// adapter.
func NewMigrator(pool *pgxpool.Pool, dir string) (*Migrator, error) {
	info, err := os.Stat(dir)
	if err != nil {
		return nil, fmt.Errorf("migrations directory: %w", err)
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("migrations directory %s is not a directory", dir)
	}
	return newMigrator(pool, os.DirFS(dir))
}

func newMigrator(pool *pgxpool.Pool, fsys fs.FS) (*Migrator, error) {
	db := stdlib.OpenDBFromPool(pool)
	provider, err := goose.NewProvider(goose.DialectPostgres, db, fsys)
	if errors.Is(err, goose.ErrNoMigrations) {
		_ = db.Close() // closes only the adapter, never the pool
		return &Migrator{}, nil
	}
	if err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("init goose: %w", err)
	}
	return &Migrator{provider: provider}, nil
}

// HasMigrations reports whether any migration files were found.
func (m *Migrator) HasMigrations() bool { return m.provider != nil }

// Up applies all pending migrations and returns the versions applied.
func (m *Migrator) Up(ctx context.Context) ([]int64, error) {
	if m.provider == nil {
		return nil, nil
	}
	results, err := m.provider.Up(ctx)
	if err != nil {
		return nil, fmt.Errorf("migrate up: %w", err)
	}
	applied := make([]int64, 0, len(results))
	for _, r := range results {
		applied = append(applied, r.Source.Version)
	}
	return applied, nil
}

// Down rolls back exactly one migration. It returns the version rolled back,
// or 0 when nothing is applied.
func (m *Migrator) Down(ctx context.Context) (int64, error) {
	if m.provider == nil {
		return 0, nil
	}
	result, err := m.provider.Down(ctx)
	if errors.Is(err, goose.ErrNoNextVersion) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("migrate down: %w", err)
	}
	return result.Source.Version, nil
}

// Status lists every migration file with its applied state.
func (m *Migrator) Status(ctx context.Context) ([]MigrationState, error) {
	if m.provider == nil {
		return nil, nil
	}
	statuses, err := m.provider.Status(ctx)
	if err != nil {
		return nil, fmt.Errorf("migration status: %w", err)
	}
	out := make([]MigrationState, 0, len(statuses))
	for _, s := range statuses {
		out = append(out, MigrationState{
			Version:   s.Source.Version,
			Source:    s.Source.Path,
			Applied:   s.State == goose.StateApplied,
			AppliedAt: s.AppliedAt,
		})
	}
	return out, nil
}

// Close releases the database/sql adapter. It does not close the pool.
func (m *Migrator) Close() error {
	if m.provider == nil {
		return nil
	}
	if err := m.provider.Close(); err != nil {
		return fmt.Errorf("close migrator: %w", err)
	}
	return nil
}

// CreateMigration writes a new timestamped, empty SQL migration file into dir
// and returns nothing else; goose prints the created path.
func CreateMigration(dir, name string) error {
	if err := goose.Create(nil, dir, name, "sql"); err != nil {
		return fmt.Errorf("create migration: %w", err)
	}
	return nil
}
