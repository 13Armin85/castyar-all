package retry

import (
	"context"
	"errors"
	"testing"
	"time"
)

var errTransient = errors.New("transient")

func fastPolicy(attempts int) Policy {
	return Policy{Attempts: attempts, Initial: time.Millisecond, Max: 2 * time.Millisecond}
}

func TestDo(t *testing.T) {
	tests := []struct {
		name        string
		attempts    int
		failures    int // fn fails this many times before succeeding
		wantCalls   int
		wantErr     bool
		wantRetries int
	}{
		{"first try", 3, 0, 1, false, 0},
		{"succeeds after retries", 3, 2, 3, false, 2},
		{"exhausted", 3, 5, 3, true, 2},
		{"single attempt", 1, 1, 1, true, 0},
		{"zero attempts means one", 0, 1, 1, true, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			calls, retries := 0, 0
			err := Do(context.Background(), fastPolicy(tt.attempts),
				func(int, time.Duration, error) { retries++ },
				func(context.Context) error {
					calls++
					if calls <= tt.failures {
						return errTransient
					}
					return nil
				})
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if err != nil && !errors.Is(err, errTransient) {
				t.Errorf("last error not wrapped: %v", err)
			}
			if calls != tt.wantCalls || retries != tt.wantRetries {
				t.Errorf("calls=%d retries=%d, want %d/%d", calls, retries, tt.wantCalls, tt.wantRetries)
			}
		})
	}
}

func TestDoStopsOnCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	calls := 0
	err := Do(ctx, Policy{Attempts: 10, Initial: time.Hour, Max: time.Hour},
		func(int, time.Duration, error) { cancel() },
		func(context.Context) error { calls++; return errTransient })

	if !errors.Is(err, context.Canceled) || !errors.Is(err, errTransient) {
		t.Fatalf("err = %v, want both context.Canceled and the last error", err)
	}
	if calls != 1 {
		t.Errorf("calls = %d, want 1", calls)
	}
}

func TestBackoffIsCapped(t *testing.T) {
	var waits []time.Duration
	_ = Do(context.Background(), Policy{Attempts: 5, Initial: time.Millisecond, Max: 3 * time.Millisecond},
		func(_ int, wait time.Duration, _ error) { waits = append(waits, wait) },
		func(context.Context) error { return errTransient })

	want := []time.Duration{time.Millisecond, 2 * time.Millisecond, 3 * time.Millisecond, 3 * time.Millisecond}
	if len(waits) != len(want) {
		t.Fatalf("waits = %v, want %v", waits, want)
	}
	for i := range want {
		if waits[i] != want[i] {
			t.Errorf("wait[%d] = %v, want %v", i, waits[i], want[i])
		}
	}
}
