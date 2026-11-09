package config

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Lookup returns the value of a configuration key and whether it is present.
// os.LookupEnv satisfies it; tests use map-backed lookups.
type Lookup func(key string) (string, bool)

// MapLookup adapts a map to a Lookup.
func MapLookup(m map[string]string) Lookup {
	return func(key string) (string, bool) {
		v, ok := m[key]
		return v, ok
	}
}

// EnvFileKey names the environment variable that overrides the env-file path.
const EnvFileKey = "ENV_FILE"

// DefaultEnvFile is read from the working directory when ENV_FILE is unset.
const DefaultEnvFile = ".env"

// ProcessLookup returns a Lookup in which real process environment variables
// take precedence over values from an optional env file.
//
// The file path is $ENV_FILE, or .env in the working directory. A missing
// file is not an error: containers and servers inject configuration through
// the process environment and normally have no env file at all.
func ProcessLookup() (Lookup, error) {
	path := DefaultEnvFile
	explicit := false
	if p, ok := os.LookupEnv(EnvFileKey); ok && strings.TrimSpace(p) != "" {
		path, explicit = p, true
	}

	file, err := ReadEnvFile(path)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) && !explicit {
			file = nil
		} else {
			return nil, err
		}
	}

	return func(key string) (string, bool) {
		if v, ok := os.LookupEnv(key); ok {
			return v, true
		}
		v, ok := file[key]
		return v, ok
	}, nil
}

// ReadEnvFile reads a dotenv-style file. See ParseEnv for the format.
func ReadEnvFile(path string) (map[string]string, error) {
	f, err := os.Open(filepath.Clean(path))
	if err != nil {
		return nil, fmt.Errorf("open env file: %w", err)
	}
	defer f.Close() // read-only; a close error cannot lose data

	values, err := ParseEnv(f)
	if err != nil {
		return nil, fmt.Errorf("env file %s: %w", path, err)
	}
	return values, nil
}

// ParseEnv parses a deliberately small dotenv subset:
//
//	# comment
//	KEY=value
//	export KEY=value
//	KEY="quoted value"   (quotes are stripped, content is literal)
//	KEY='quoted value'
//	KEY=value # trailing comment (unquoted values only)
//
// There is no variable interpolation and no multi-line values. Error messages
// cite line numbers but never the line content, which may be a secret.
func ParseEnv(r io.Reader) (map[string]string, error) {
	values := make(map[string]string)
	scanner := bufio.NewScanner(r)
	line := 0
	for scanner.Scan() {
		line++
		text := strings.TrimSpace(scanner.Text())
		if text == "" || strings.HasPrefix(text, "#") {
			continue
		}
		text = strings.TrimPrefix(text, "export ")

		key, value, found := strings.Cut(text, "=")
		key = strings.TrimSpace(key)
		if !found || !validEnvKey(key) {
			return nil, fmt.Errorf("line %d: expected KEY=value", line)
		}

		value = strings.TrimSpace(value)
		switch {
		case len(value) >= 2 && (value[0] == '"' || value[0] == '\''):
			quote := value[0]
			end := strings.IndexByte(value[1:], quote)
			if end < 0 {
				return nil, fmt.Errorf("line %d: unterminated quoted value", line)
			}
			value = value[1 : end+1]
		default:
			if i := strings.Index(value, " #"); i >= 0 {
				value = strings.TrimSpace(value[:i])
			}
		}
		values[key] = value
	}
	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("read: %w", err)
	}
	return values, nil
}

func validEnvKey(key string) bool {
	if key == "" {
		return false
	}
	for i, r := range key {
		switch {
		case r == '_', r >= 'A' && r <= 'Z', r >= 'a' && r <= 'z':
		case r >= '0' && r <= '9' && i > 0:
		default:
			return false
		}
	}
	return true
}
