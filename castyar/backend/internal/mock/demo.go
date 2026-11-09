package mock

import (
	"context"
	"errors"
	"fmt"
	"io"
)

// step is one deterministic demo scenario. check returns nil when the
// observed outcome matches the expectation (success or a specific failure).
type step struct {
	name  string
	run   func(ctx context.Context, svc *Service) (string, error)
	check func(err error) error
}

func expectSuccess(err error) error {
	if err != nil {
		return fmt.Errorf("expected success, got: %w", err)
	}
	return nil
}

func expectError(target error) func(error) error {
	return func(err error) error {
		if !errors.Is(err, target) {
			return fmt.Errorf("expected error %q, got: %w", target.Error(), err)
		}
		return nil
	}
}

func steps() []step {
	return []step{
		{
			name: "save a valid record",
			run: func(ctx context.Context, svc *Service) (string, error) {
				return "saved mock-001", svc.Save(ctx, Record{ID: "mock-001", Body: "hello from the in-memory store"})
			},
			check: expectSuccess,
		},
		{
			name: "load the saved record",
			run: func(ctx context.Context, svc *Service) (string, error) {
				r, err := svc.Load(ctx, "mock-001")
				return fmt.Sprintf("loaded %s: %q", r.ID, r.Body), err
			},
			check: expectSuccess,
		},
		{
			name: "load a missing record",
			run: func(ctx context.Context, svc *Service) (string, error) {
				_, err := svc.Load(ctx, "mock-404")
				return "", err
			},
			check: expectError(ErrNotFound),
		},
		{
			name: "reject an invalid record",
			run: func(ctx context.Context, svc *Service) (string, error) {
				return "", svc.Save(ctx, Record{ID: ""})
			},
			check: expectError(ErrInvalid),
		},
		{
			name: "honour a cancelled context",
			run: func(ctx context.Context, svc *Service) (string, error) {
				cancelled, cancel := context.WithCancel(ctx)
				cancel()
				_, err := svc.Load(cancelled, "mock-001")
				return "", err
			},
			check: expectError(context.Canceled),
		},
	}
}

// RunDemo executes the scenarios against svc and writes a report to out. It
// returns an error if any scenario did not behave as expected.
func RunDemo(ctx context.Context, svc *Service, out io.Writer) error {
	var failed int
	for i, s := range steps() {
		detail, err := s.run(ctx, svc)
		verdict := "ok"
		if cerr := s.check(err); cerr != nil {
			verdict, detail = "UNEXPECTED", cerr.Error()
			failed++
		} else if err != nil {
			detail = "expected failure: " + err.Error()
		}
		if _, werr := fmt.Fprintf(out, "  [%d] %-28s %-10s %s\n", i+1, s.name, verdict, detail); werr != nil {
			return fmt.Errorf("write demo output: %w", werr)
		}
	}
	if failed > 0 {
		return fmt.Errorf("%d demo step(s) behaved unexpectedly", failed)
	}
	return nil
}
