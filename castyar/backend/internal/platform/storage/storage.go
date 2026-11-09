// Package storage provides an S3-compatible object storage client built on
// the AWS SDK for Go v2. Locally it talks to MinIO; in production it can
// talk to any S3-compatible service.
//
// The package deliberately offers no upload/download helpers yet. Feature
// modules will get the underlying *s3.Client via S3() and define the
// operations they actually need.
package storage

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"

	"github.com/aws/aws-sdk-go-v2/aws"
	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"

	"castyar/backend/internal/config"
)

// Classified bucket errors, usable with errors.Is.
var (
	ErrBucketNotFound = errors.New("bucket does not exist")
	ErrAccessDenied   = errors.New("access to bucket denied")
)

// Client wraps an S3 client bound to the configured bucket.
type Client struct {
	s3     *s3.Client
	bucket string
	target string
}

// New builds a client from configuration. It performs no network I/O; use
// CheckBucket to verify connectivity.
//
// Credentials are static (from configuration) and the SDK's shared-config
// and instance-metadata lookups are bypassed on purpose, so behaviour is the
// same on a laptop, in CI and on a VPS.
func New(cfg config.Storage) *Client {
	httpClient := awshttp.NewBuildableClient().WithDialerOptions(func(d *net.Dialer) {
		d.Timeout = cfg.ConnectTimeout
	}).WithTransportOptions(func(t *http.Transport) {
		t.TLSHandshakeTimeout = cfg.ConnectTimeout
	})

	opts := s3.Options{
		Region:       cfg.Region,
		Credentials:  aws.NewCredentialsCache(credentials.NewStaticCredentialsProvider(cfg.AccessKey.Reveal(), cfg.SecretKey.Reveal(), "")),
		UsePathStyle: cfg.UsePathStyle,
		HTTPClient:   httpClient,
	}
	if endpoint := cfg.EndpointURL(); endpoint != "" {
		opts.BaseEndpoint = aws.String(endpoint)
	}

	target := cfg.EndpointURL()
	if target == "" {
		target = "default endpoint (" + cfg.Region + ")"
	}
	return &Client{s3: s3.New(opts), bucket: cfg.Bucket, target: target}
}

// S3 exposes the underlying SDK client for future feature code.
func (c *Client) S3() *s3.Client { return c.s3 }

// Bucket returns the configured bucket name.
func (c *Client) Bucket() string { return c.bucket }

// CheckBucket verifies that the configured bucket exists and that the
// credentials may access it, using HeadBucket. Unlike ListBuckets this works
// with credentials scoped to a single bucket.
func (c *Client) CheckBucket(ctx context.Context) error {
	_, err := c.s3.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: aws.String(c.bucket)})
	if err != nil {
		return fmt.Errorf("head bucket %q at %s: %w", c.bucket, c.target, classify(err))
	}
	return nil
}

// EnsureBucket creates the configured bucket if it is missing and reports
// whether it created it. It is meant for explicit local development
// provisioning only; callers must not invoke it in production, where
// buckets are provisioned by infrastructure tooling with proper policies.
func (c *Client) EnsureBucket(ctx context.Context) (bool, error) {
	err := c.CheckBucket(ctx)
	if err == nil {
		return false, nil
	}
	if !errors.Is(err, ErrBucketNotFound) {
		return false, err
	}

	_, err = c.s3.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: aws.String(c.bucket)})
	var owned *types.BucketAlreadyOwnedByYou
	if errors.As(err, &owned) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("create bucket %q at %s: %w", c.bucket, c.target, classify(err))
	}
	return true, nil
}

// classify maps HTTP status codes to sentinel errors while keeping the
// original error in the chain.
func classify(err error) error {
	var re *awshttp.ResponseError
	if errors.As(err, &re) {
		switch re.HTTPStatusCode() {
		case http.StatusNotFound:
			return fmt.Errorf("%w: %w", ErrBucketNotFound, err)
		case http.StatusForbidden:
			return fmt.Errorf("%w: %w", ErrAccessDenied, err)
		}
	}
	return err
}
