package registry

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"os"
	"sync"
	"testing"
	"time"

	"go.vicoworks.com/open-persona/persona"
)

// Needs Postgres, like TestRegistryRoundTrip.
func TestCatalogConcurrency(t *testing.T) {
	url := os.Getenv("OPENPERSONA_TEST_REGISTRY_URL")
	if url == "" {
		t.Skip("OPENPERSONA_TEST_REGISTRY_URL is not set")
	}
	ctx := context.Background()
	suffix := make([]byte, 4)
	rand.Read(suffix)
	reg, err := Open(ctx, url, Options{Schema: "openpersona_test_" + hex.EncodeToString(suffix), MaxConns: 8})
	if err != nil {
		t.Fatal(err)
	}
	defer reg.Close()
	defer reg.DropSchema(ctx)
	if _, err := reg.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	if _, _, err := reg.Push(ctx, trainPack(t, "1.0.0", "WHEN spend exceeds Rp 5,000,000 THEN the CFO approves."), PushOptions{}); err != nil {
		t.Fatal(err)
	}

	// Concurrent first requests share one download and get the same pack.
	cat := &Catalog{Registry: reg, Dir: t.TempDir(), Refresh: 100 * time.Millisecond, Logf: t.Logf}
	defer cat.Close()
	var wg sync.WaitGroup
	got := make([]*persona.Persona, 20)
	for i := range got {
		wg.Add(1)
		go func() {
			defer wg.Done()
			got[i], _ = cat.Persona(ctx, "fina")
		}()
	}
	wg.Wait()
	for i, p := range got {
		if p == nil || p != got[0] {
			t.Fatalf("request %d got %p, want the shared pack %p", i, p, got[0])
		}
	}

	// A newer version: requests keep being served from the open pack while
	// one background refresh swaps it in.
	if _, _, err := reg.Push(ctx, trainPack(t, "1.1.0", "WHEN spend exceeds Rp 10,000,000 THEN the CFO approves."), PushOptions{}); err != nil {
		t.Fatal(err)
	}
	time.Sleep(150 * time.Millisecond) // past Refresh
	start := time.Now()
	p, err := cat.Persona(ctx, "fina")
	if err != nil || p.Spec.Version != "1.0.0" {
		t.Fatalf("stale request: %v %v, want 1.0.0 at once", p, err)
	}
	if d := time.Since(start); d > 50*time.Millisecond {
		t.Fatalf("a stale request waited %s for the registry", d)
	}
	deadline := time.Now().Add(20 * time.Second)
	for {
		p, _ := cat.Persona(ctx, "fina")
		if p.Spec.Version == "1.1.0" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the background refresh never swapped in 1.1.0")
		}
		time.Sleep(50 * time.Millisecond)
	}

	// Prefetch opens every published persona ahead of requests.
	warm := &Catalog{Registry: reg, Dir: t.TempDir()}
	defer warm.Close()
	if err := warm.Prefetch(ctx, nil, 4); err != nil {
		t.Fatal(err)
	}
	warm.mu.Lock()
	e := warm.entries["fina"]
	warm.mu.Unlock()
	if e == nil || e.p == nil || e.p.Spec.Version != "1.1.0" {
		t.Fatalf("prefetch did not open fina@1.1.0: %+v", e)
	}
	if err := warm.Prefetch(ctx, []string{"no-such-persona"}, 4); err == nil {
		t.Fatal("prefetching an unknown persona reported no error")
	}
}
