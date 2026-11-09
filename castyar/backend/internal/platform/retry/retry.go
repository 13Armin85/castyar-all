// Package retry runs an operation a bounded number of times with
// exponential backoff. It exists for startup connectivity, where a container
// dependency can be a few seconds behind its health check.
package retry

import (
	"context"
	"fmt"
	"time"
)

// Policy bounds the retries.
type Policy struct {
	// Attempts is the total number of tries, including the first. Values
	// below 1 are treated as 1.
	Attempts int
	// Initial is the delay after the first failure.
	Initial time.Duration
	// Max caps the delay between attempts.
	Max time.Duration
}

// DefaultPolicy returns the startup policy used for infrastructure clients.
func DefaultPolicy(attempts int) Policy {
	return Policy{Attempts: attempts, Initial: 500 * time.Millisecond, Max: 5 * time.Second}
}

// Do calls fn until it succeeds, the attempts are exhausted, or ctx is done.
// onRetry, when non-nil, is called before each wait so callers can log.
// The last error from fn is returned, wrapped with the attempt count.
func Do(ctx context.Context, p Policy, onRetry func(attempt int, wait time.Duration, err error), fn func(context.Context) error) error {
	attempts := max(p.Attempts, 1)
	delay := p.Initial

	var err error
	for attempt := 1; ; attempt++ {
		if err = fn(ctx); err == nil {
			return nil
		}
		if attempt >= attempts {
			break
		}
		if onRetry != nil {
			onRetry(attempt, delay, err)
		}

		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return fmt.Errorf("gave up after %d attempt(s): %w (last error: %w)", attempt, ctx.Err(), err)
		case <-timer.C:
		}
		delay = min(delay*2, p.Max)
	}
	if attempts == 1 {
		return err
	}
	return fmt.Errorf("gave up after %d attempts: %w", attempts, err)
}
