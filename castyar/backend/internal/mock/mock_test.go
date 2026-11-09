package mock

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"sync"
	"testing"

	"castyar/backend/internal/platform/logging"
)

func newTestService() *Service {
	return NewService(NewMemoryStore(), logging.Discard())
}

func TestServiceSaveAndLoad(t *testing.T) {
	ctx := context.Background()
	svc := newTestService()

	if err := svc.Save(ctx, Record{ID: "a", Body: "one"}); err != nil {
		t.Fatalf("Save: %v", err)
	}
	got, err := svc.Load(ctx, "a")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if got != (Record{ID: "a", Body: "one"}) {
		t.Errorf("Load = %+v", got)
	}

	// Save replaces.
	if err := svc.Save(ctx, Record{ID: "a", Body: "two"}); err != nil {
		t.Fatal(err)
	}
	if got, _ := svc.Load(ctx, "a"); got.Body != "two" {
		t.Errorf("Body = %q after replace", got.Body)
	}
}

func TestServiceErrors(t *testing.T) {
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()

	tests := []struct {
		name string
		run  func(*Service) error
		want error
	}{
		{"missing record", func(s *Service) error { _, err := s.Load(context.Background(), "nope"); return err }, ErrNotFound},
		{"empty id", func(s *Service) error { return s.Save(context.Background(), Record{}) }, ErrInvalid},
		{"oversized body", func(s *Service) error {
			return s.Save(context.Background(), Record{ID: "x", Body: strings.Repeat("b", MaxBodyLen+1)})
		}, ErrInvalid},
		{"cancelled save", func(s *Service) error { return s.Save(cancelled, Record{ID: "x"}) }, context.Canceled},
		{"cancelled load", func(s *Service) error { _, err := s.Load(cancelled, "x"); return err }, context.Canceled},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := tt.run(newTestService())
			if !errors.Is(err, tt.want) {
				t.Fatalf("err = %v, want %v", err, tt.want)
			}
		})
	}
}

// failingStore proves the service depends only on the Store interface.
type failingStore struct{ err error }

func (f failingStore) Put(context.Context, Record) error           { return f.err }
func (f failingStore) Get(context.Context, string) (Record, error) { return Record{}, f.err }

func TestServiceWrapsStoreErrors(t *testing.T) {
	storeErr := errors.New("backend unavailable")
	svc := NewService(failingStore{err: storeErr}, logging.Discard())

	err := svc.Save(context.Background(), Record{ID: "k"})
	if !errors.Is(err, storeErr) || !strings.Contains(err.Error(), `"k"`) {
		t.Fatalf("Save err = %v", err)
	}
	if _, err := svc.Load(context.Background(), "k"); !errors.Is(err, storeErr) {
		t.Fatalf("Load err = %v", err)
	}
}

func TestMemoryStoreConcurrentAccess(t *testing.T) {
	store := NewMemoryStore()
	ctx := context.Background()
	var wg sync.WaitGroup
	for i := range 50 {
		wg.Add(2)
		id := string(rune('a' + i%26))
		go func() { defer wg.Done(); _ = store.Put(ctx, Record{ID: id}) }()
		go func() { defer wg.Done(); _, _ = store.Get(ctx, id) }()
	}
	wg.Wait()
}

func TestRunDemo(t *testing.T) {
	var out bytes.Buffer
	if err := RunDemo(context.Background(), newTestService(), &out); err != nil {
		t.Fatalf("RunDemo: %v\n%s", err, out.String())
	}
	if strings.Contains(out.String(), "UNEXPECTED") {
		t.Errorf("unexpected step:\n%s", out.String())
	}
	if got := strings.Count(out.String(), " ok "); got != len(steps()) {
		t.Errorf("%d ok steps, want %d:\n%s", got, len(steps()), out.String())
	}
}

func TestRunDemoDetectsMisbehaviour(t *testing.T) {
	// A store that never finds anything makes the "load saved record" step fail.
	svc := NewService(failingStore{err: ErrNotFound}, logging.Discard())
	var out bytes.Buffer
	if err := RunDemo(context.Background(), svc, &out); err == nil {
		t.Fatalf("expected RunDemo to report unexpected behaviour:\n%s", out.String())
	}
}
