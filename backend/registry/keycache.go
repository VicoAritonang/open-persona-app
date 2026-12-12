package registry

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/sync/singleflight"

	"go.vicoworks.com/open-persona/server"
)

var _ server.Authenticator = (*KeyCache)(nil)

// KeyCache authenticates API keys from memory. A key is looked up in the
// database once per TTL, and concurrent requests with the same key share
// that one lookup (singleflight), so a burst from one customer costs one
// query. Its last-used time goes to the Recorder instead of an UPDATE on
// the request path.
//
// A revoked key keeps working for at most TTL in other processes; Forget
// drops it at once in this one.
type KeyCache struct {
	lookup  func(ctx context.Context, hash string) (*server.Principal, error)
	touch   func(keyID string)
	ttl     time.Duration
	group   singleflight.Group
	mu      sync.RWMutex
	entries map[string]keyEntry // by key hash
}

type keyEntry struct {
	p       *server.Principal // nil: the key is unknown or revoked
	expires time.Time
}

const maxCachedKeys = 10000

// KeyCache returns a KeyCache over the registry's keys. rec receives
// last-used times; ttl defaults to 30 seconds.
func (r *Registry) KeyCache(rec *Recorder, ttl time.Duration) *KeyCache {
	touch := func(string) {}
	if rec != nil {
		touch = rec.Touch
	}
	return newKeyCache(r.lookupKey, touch, ttl)
}

func newKeyCache(lookup func(context.Context, string) (*server.Principal, error), touch func(string), ttl time.Duration) *KeyCache {
	if ttl <= 0 {
		ttl = 30 * time.Second
	}
	return &KeyCache{lookup: lookup, touch: touch, ttl: ttl, entries: map[string]keyEntry{}}
}

// Authenticate implements server.Authenticator.
func (c *KeyCache) Authenticate(ctx context.Context, token string) (*server.Principal, error) {
	if len(token) <= len(KeyPrefix) || token[:len(KeyPrefix)] != KeyPrefix {
		return nil, server.ErrUnauthorized
	}
	hash := HashKey(token)
	c.mu.RLock()
	e, ok := c.entries[hash]
	c.mu.RUnlock()
	if !ok || time.Now().After(e.expires) {
		v, err, _ := c.group.Do(hash, func() (any, error) {
			// Detached from one caller's cancellation: others wait on it too.
			ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
			defer cancel()
			p, err := c.lookup(ctx, hash)
			if err != nil && !errors.Is(err, server.ErrUnauthorized) {
				return nil, err // a database error is not cached
			}
			e := keyEntry{p: p, expires: time.Now().Add(c.ttl)}
			if p == nil {
				e.expires = time.Now().Add(c.ttl / 6) // unknown keys: shorter, so a new key works soon
			}
			c.mu.Lock()
			if len(c.entries) >= maxCachedKeys { // bound memory against random tokens
				clear(c.entries)
			}
			c.entries[hash] = e
			c.mu.Unlock()
			return e, nil
		})
		if err != nil {
			return nil, err
		}
		e = v.(keyEntry)
	}
	if e.p == nil {
		return nil, server.ErrUnauthorized
	}
	c.touch(e.p.KeyID)
	p := *e.p // callers get their own copy
	return &p, nil
}

// Forget drops a key from the cache, after it is revoked.
func (c *KeyCache) Forget(keyID string) {
	c.mu.Lock()
	for h, e := range c.entries {
		if e.p != nil && e.p.KeyID == keyID {
			delete(c.entries, h)
		}
	}
	c.mu.Unlock()
}

// lookupKey reads an active key by its hash, without writing anything.
func (r *Registry) lookupKey(ctx context.Context, hash string) (*server.Principal, error) {
	p := &server.Principal{}
	err := r.pool.QueryRow(ctx, r.q(`SELECT id, owner, personas, scopes FROM {{schema}}.api_keys WHERE key_sha256 = $1 AND revoked_at IS NULL`),
		hash).Scan(&p.KeyID, &p.Owner, &p.Personas, &p.Scopes)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, server.ErrUnauthorized
	}
	if err != nil {
		return nil, err
	}
	return p, nil
}
