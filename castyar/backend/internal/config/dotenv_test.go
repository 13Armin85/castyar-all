package config

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseEnv(t *testing.T) {
	input := `
# comment
PLAIN=value
export EXPORTED=yes
SPACED =  padded value
DOUBLE="quoted # not a comment"
SINGLE='single quoted'
TRAILING=value # comment
EMPTY=
URL=postgres://u:p@h:5432/d?sslmode=disable
`
	got, err := ParseEnv(strings.NewReader(input))
	if err != nil {
		t.Fatalf("ParseEnv: %v", err)
	}
	want := map[string]string{
		"PLAIN":    "value",
		"EXPORTED": "yes",
		"SPACED":   "padded value",
		"DOUBLE":   "quoted # not a comment",
		"SINGLE":   "single quoted",
		"TRAILING": "value",
		"EMPTY":    "",
		"URL":      "postgres://u:p@h:5432/d?sslmode=disable",
	}
	if len(got) != len(want) {
		t.Errorf("got %d keys, want %d: %v", len(got), len(want), got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %q, want %q", k, got[k], v)
		}
	}
}

func TestParseEnvErrors(t *testing.T) {
	tests := map[string]string{
		"no equals":    "JUSTAKEY\n",
		"bad key":      "1BAD=x\n",
		"space in key": "MY KEY=x\n",
		"unterminated": "K=\"open\n",
		"empty key":    "=value\n",
	}
	for name, input := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := ParseEnv(strings.NewReader("OK=1\n" + input))
			if err == nil {
				t.Fatal("expected an error")
			}
			if !strings.Contains(err.Error(), "line 2") {
				t.Errorf("error should cite line 2: %v", err)
			}
		})
	}
}

func TestParseEnvErrorDoesNotEchoLine(t *testing.T) {
	_, err := ParseEnv(strings.NewReader("PASSWORD supersecret\n"))
	if err == nil || strings.Contains(err.Error(), "supersecret") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestProcessLookupPrecedence(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "test.env")
	if err := os.WriteFile(path, []byte("FROM_FILE=file\nOVERRIDDEN=file\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv(EnvFileKey, path)
	t.Setenv("OVERRIDDEN", "process")

	lookup, err := ProcessLookup()
	if err != nil {
		t.Fatalf("ProcessLookup: %v", err)
	}
	if v, _ := lookup("FROM_FILE"); v != "file" {
		t.Errorf("FROM_FILE = %q", v)
	}
	if v, _ := lookup("OVERRIDDEN"); v != "process" {
		t.Errorf("OVERRIDDEN = %q, process env must win", v)
	}
	if _, ok := lookup("CASTYAR_TEST_DOES_NOT_EXIST"); ok {
		t.Error("unexpected value for unknown key")
	}
}

func TestProcessLookupMissingFile(t *testing.T) {
	t.Run("explicit path must exist", func(t *testing.T) {
		t.Setenv(EnvFileKey, filepath.Join(t.TempDir(), "missing.env"))
		if _, err := ProcessLookup(); !errors.Is(err, fs.ErrNotExist) {
			t.Fatalf("err = %v, want not-exist", err)
		}
	})
	t.Run("default path is optional", func(t *testing.T) {
		t.Setenv(EnvFileKey, "")
		t.Chdir(t.TempDir())
		if _, err := ProcessLookup(); err != nil {
			t.Fatalf("ProcessLookup: %v", err)
		}
	})
}
