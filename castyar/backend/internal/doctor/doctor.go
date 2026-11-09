// Package doctor runs real infrastructure connectivity checks and renders a
// pass/fail report. It never fabricates results: a check passes only if its
// function returned nil within the timeout.
package doctor

import (
	"context"
	"fmt"
	"io"
	"strings"
	"sync"
	"time"
)

// Status of a single check.
type Status string

const (
	StatusPass    Status = "PASS"
	StatusFail    Status = "FAIL"
	StatusNotRun  Status = "NOT RUN"
	labelWidth           = 14
	overallHealth        = "HEALTHY"
	overallBad           = "UNHEALTHY"
)

// Check is a named connectivity probe.
type Check struct {
	Name string
	// Target is a credential-free description of what is checked.
	Target string
	Run    func(ctx context.Context) error
}

// Result is the outcome of one check.
type Result struct {
	Name     string
	Target   string
	Status   Status
	Err      error
	Duration time.Duration
}

// Run executes checks concurrently, each bounded by timeout, and returns
// results in the order the checks were given.
func Run(ctx context.Context, timeout time.Duration, checks []Check) []Result {
	results := make([]Result, len(checks))
	var wg sync.WaitGroup
	for i, c := range checks {
		wg.Add(1)
		go func() {
			defer wg.Done()
			cctx, cancel := context.WithTimeout(ctx, timeout)
			defer cancel()
			start := time.Now()
			err := c.Run(cctx)
			r := Result{Name: c.Name, Target: c.Target, Status: StatusPass, Duration: time.Since(start)}
			if err != nil {
				r.Status, r.Err = StatusFail, err
			}
			results[i] = r
		}()
	}
	wg.Wait()
	return results
}

// NotRun returns NOT RUN results for checks that could not execute, for
// example because configuration is invalid.
func NotRun(names ...string) []Result {
	out := make([]Result, len(names))
	for i, n := range names {
		out[i] = Result{Name: n, Status: StatusNotRun}
	}
	return out
}

// Healthy reports whether every result passed.
func Healthy(results []Result) bool {
	for _, r := range results {
		if r.Status != StatusPass {
			return false
		}
	}
	return len(results) > 0
}

// Write renders the report. Error messages are printed as returned by the
// checks; the checks are responsible for not embedding secrets (all clients
// in this project report hosts and usernames only).
func Write(w io.Writer, results []Result) error {
	var b strings.Builder
	b.WriteString("Backend Infrastructure Diagnostics\n\n")
	for _, r := range results {
		line := fmt.Sprintf("%-*s %-8s", labelWidth, r.Name+":", r.Status)
		if r.Target != "" {
			line += " " + r.Target
		}
		if r.Duration > 0 {
			line += " (" + r.Duration.Round(time.Millisecond).String() + ")"
		}
		b.WriteString(strings.TrimRight(line, " ") + "\n")
		if r.Err != nil {
			for _, line := range strings.Split(r.Err.Error(), "\n") {
				fmt.Fprintf(&b, "%*s- %s\n", labelWidth+1, "", line)
			}
		}
	}
	overall := overallBad
	if Healthy(results) {
		overall = overallHealth
	}
	fmt.Fprintf(&b, "\nOverall: %s\n", overall)
	_, err := io.WriteString(w, b.String())
	return err
}
