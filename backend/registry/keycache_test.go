package registry

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"go.vicoworks.com/open-persona/server"
)

func TestKeyCacheSharesOneLookup(t *testing.T) {
	var lookups atomic.Int32
	key := NewKey()
	lookup := func(ctx context.Context, hash string) (*server.Principal, error) {
		lookups.Add(1)
		time.Sleep(50 * time.Millisecond) // a slow database: callers pile up
		if hash != HashKey(key) {
			return nil, server.ErrUnauthorized
		}
		return &server.Principal{KeyID: "key_1", Personas: []string{"fina"}, Scopes: []string{server.ScopeChat}}, nil
	}
	var touched sync.Map
	c := newKeyCache(lookup, func(id string) { touched.Store(id, true) }, time.Minute)

	var wg sync.WaitGroup
	errs := make(chan error, 100)
	for i := 0; i < 100; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			p, err := c.Authenticate(context.Background(), key)
			if err == nil && p.KeyID != "key_1" {
				err = errors.New("wrong principal")
			}
			if err == nil {
				p.Personas = nil // callers own their copy
			}
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	if n := lookups.Load(); n != 1 {
		t.Fatalf("%d database lookups for 100 concurrent requests, want 1", n)
	}
	if p, _ := c.Authenticate(context.Background(), key); len(p.Personas) != 1 {
		t.Fatal("a caller's change reached the cached principal")
	}
	if _, ok := touched.Load("key_1"); !ok {
		t.Fatal("the key's use was not recorded")
	}

	// Unknown keys are refused, and remembered for a while too.
	for i := 0; i < 3; i++ {
		if _, err := c.Authenticate(context.Background(), NewKey()); !errors.Is(err, server.ErrUnauthorized) {
			t.Fatalf("unknown key: %v", err)
		}
	}
	if _, err := c.Authenticate(context.Background(), "not-a-key"); !errors.Is(err, server.ErrUnauthorized) {
		t.Fatalf("malformed key: %v", err)
	}
	if n := lookups.Load(); n != 4 { // 3 distinct unknown keys; the malformed one never reaches the database
		t.Fatalf("%d lookups, want 4", n)
	}

	// Forget makes the next request look the key up again (after a revoke).
	c.Forget("key_1")
	c.Authenticate(context.Background(), key)
	if n := lookups.Load(); n != 5 {
		t.Fatalf("after Forget: %d lookups, want 5", n)
	}
}

func TestKeyCacheDoesNotCacheDatabaseErrors(t *testing.T) {
	var fail atomic.Bool
	fail.Store(true)
	c := newKeyCache(func(ctx context.Context, hash string) (*server.Principal, error) {
		if fail.Load() {
			return nil, errors.New("connection refused")
		}
		return &server.Principal{KeyID: "key_1"}, nil
	}, func(string) {}, time.Minute)
	key := NewKey()
	if _, err := c.Authenticate(context.Background(), key); err == nil || errors.Is(err, server.ErrUnauthorized) {
		t.Fatalf("database error: got %v, want the error itself", err)
	}
	fail.Store(false)
	if p, err := c.Authenticate(context.Background(), key); err != nil || p.KeyID != "key_1" {
		t.Fatalf("after recovery: %+v, %v", p, err)
	}
}
