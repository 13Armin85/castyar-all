package identityv1

import _ "embed"

// Contract is the exact source used by generated gRPC clients.
//
//go:embed identity.proto
var Contract []byte
