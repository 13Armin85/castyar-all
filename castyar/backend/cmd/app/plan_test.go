package main

import (
	"errors"
	"testing"
)

func TestPlanCommandRejectsInvalidGrantsBeforeConnecting(t *testing.T) {
	for _, args := range [][]string{nil, {"set", "1", "bronze"}, {"set", "0", "gold"}, {"set", "-1", "gold"}, {"set", "1 OR true", "silver"}, {"set", "1", "gold", "extra"}, {"set", "1", "gold", "--expires", "bad"}, {"set", "1", "free", "--expires", "2027-11-13T00:00:00Z"}} {
		if _, _, err := parsePlanArgs(args); !errors.Is(err, errUsage) {
			t.Fatalf("invalid assignment accepted: %v", args)
		}
	}
	if _, _, err := parsePlanArgs([]string{"set", "42", "gold", "--expires", "2027-11-13T00:00:00Z"}); err != nil {
		t.Fatal(err)
	}
	for _, plan := range []string{"free", "silver", "gold"} {
		id, got, err := parsePlanArgs([]string{"set", "42", plan})
		if err != nil || id != 42 || got != plan {
			t.Fatal(id, got, err)
		}
	}
}
