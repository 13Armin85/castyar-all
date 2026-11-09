// Package mock is a small, self-contained, in-memory demonstration of the
// project's coding conventions: a consumer-defined interface, an in-memory
// implementation, explicit dependency injection, context propagation,
// structured logging and error wrapping.
//
// It is NOT product functionality. Records here are neutral technical
// placeholders, nothing is persisted, and no infrastructure is touched. The
// whole package (plus cmd/demo) can be deleted without affecting anything
// else.
package mock

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
)

// Sentinel errors, matched with errors.Is.
var (
	ErrNotFound = errors.New("record not found")
	ErrInvalid  = errors.New("invalid record")
)

// MaxBodyLen bounds Record.Body to keep the demo's validation concrete.
const MaxBodyLen = 256

// Record is a neutral key/value pair.
type Record struct {
	ID   string
	Body string
}

// Store is the persistence port the Service depends on. It is declared here,
// next to its consumer, and kept to the two methods the Service uses.
type Store interface {
	Put(ctx context.Context, r Record) error
	Get(ctx context.Context, id string) (Record, error)
}

// MemoryStore is a concurrency-safe in-memory Store.
type MemoryStore struct {
	mu      sync.RWMutex
	records map[string]Record
}

// NewMemoryStore returns an empty store.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{records: make(map[string]Record)}
}

// Put stores or replaces r.
func (s *MemoryStore) Put(ctx context.Context, r Record) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.records[r.ID] = r
	return nil
}

// Get returns the record with the given id or ErrNotFound.
func (s *MemoryStore) Get(ctx context.Context, id string) (Record, error) {
	if err := ctx.Err(); err != nil {
		return Record{}, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	r, ok := s.records[id]
	if !ok {
		return Record{}, ErrNotFound
	}
	return r, nil
}

// Service validates input and delegates to a Store.
type Service struct {
	store  Store
	logger *slog.Logger
}

// NewService injects the service's dependencies explicitly.
func NewService(store Store, logger *slog.Logger) *Service {
	return &Service{store: store, logger: logger}
}

// Save validates and stores r.
func (s *Service) Save(ctx context.Context, r Record) error {
	if err := validate(r); err != nil {
		return fmt.Errorf("save record: %w", err)
	}
	if err := s.store.Put(ctx, r); err != nil {
		return fmt.Errorf("save record %q: %w", r.ID, err)
	}
	s.logger.DebugContext(ctx, "mock record saved", "record_id", r.ID, "body_len", len(r.Body))
	return nil
}

// Load fetches the record with the given id.
func (s *Service) Load(ctx context.Context, id string) (Record, error) {
	r, err := s.store.Get(ctx, id)
	if err != nil {
		return Record{}, fmt.Errorf("load record %q: %w", id, err)
	}
	s.logger.DebugContext(ctx, "mock record loaded", "record_id", id)
	return r, nil
}

func validate(r Record) error {
	switch {
	case r.ID == "":
		return fmt.Errorf("%w: id is empty", ErrInvalid)
	case len(r.Body) > MaxBodyLen:
		return fmt.Errorf("%w: body exceeds %d bytes", ErrInvalid, MaxBodyLen)
	}
	return nil
}
