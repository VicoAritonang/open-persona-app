package registry

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"golang.org/x/sync/errgroup"

	"go.vicoworks.com/open-persona/persona"
)

// Catalog serves the latest published version of every persona in the
// registry, pulling each pack into Dir the first time it is asked for and
// keeping it open. It suits servers whose disk is a cache (AWS Lambda's
// /tmp, a small EC2 instance): a cold start downloads only the packs that
// are actually used, and a pack already on disk with the right hash is not
// downloaded again.
//
// Requests never wait for the registry once a persona is open: when its
// version is older than Refresh, the request is served from the open pack
// and one background goroutine asks the registry for a newer version
// (stale-while-revalidate). Only the very first request for a persona
// waits for its download; concurrent first requests share it.
type Catalog struct {
	Registry *Registry
	Dir      string
	// Refresh is how long a resolved version is trusted before the registry
	// is asked again for the latest one (default 5 minutes).
	Refresh time.Duration
	// Configure is called on every newly opened pack, for example to set its
	// Embedder. Optional.
	Configure func(*persona.Persona) error
	// Logf receives background refresh failures (default log.Printf).
	Logf func(format string, args ...any)
	// Retire is how long a replaced version stays open for the requests
	// still using it before it is closed and its file removed (default 20
	// minutes, longer than any request: streams, jobs and trainings).
	Retire time.Duration

	mu      sync.Mutex
	entries map[string]*catalogEntry
}

type catalogEntry struct {
	mu         sync.Mutex // held while the first download runs
	p          *persona.Persona
	sha        string
	checked    time.Time
	refreshing bool
	retired    []*persona.Persona // replaced versions, closed after Retire
}

func (c *Catalog) refreshEvery() time.Duration {
	if c.Refresh > 0 {
		return c.Refresh
	}
	return 5 * time.Minute
}

// Persona returns the latest published version of id.
func (c *Catalog) Persona(ctx context.Context, id string) (*persona.Persona, error) {
	if err := persona.CheckID(id); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrNotFound, err)
	}
	c.mu.Lock()
	if c.entries == nil {
		c.entries = make(map[string]*catalogEntry)
	}
	e := c.entries[id]
	if e == nil {
		e = &catalogEntry{}
		c.entries[id] = e
	}
	c.mu.Unlock()

	e.mu.Lock() // one download per persona at a time; other personas proceed
	defer e.mu.Unlock()
	if e.p != nil {
		if time.Since(e.checked) >= c.refreshEvery() && !e.refreshing {
			e.refreshing = true
			go c.refresh(id, e)
		}
		return e.p, nil
	}
	v, err := c.Registry.Resolve(ctx, id, "")
	if err != nil {
		return nil, err
	}
	p, err := c.open(ctx, v)
	if err != nil {
		return nil, err
	}
	e.p, e.sha, e.checked = p, v.SHA256, time.Now()
	return p, nil
}

// refresh checks the registry for a newer version of an open persona and
// swaps it in. Requests keep using the open pack meanwhile.
func (c *Catalog) refresh(id string, e *catalogEntry) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	var p *persona.Persona
	v, err := c.Registry.Resolve(ctx, id, "")
	e.mu.Lock()
	same := err == nil && v.SHA256 == e.sha
	e.mu.Unlock()
	if err == nil && !same {
		p, err = c.open(ctx, v)
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.refreshing, e.checked = false, time.Now() // on failure too: retry after Refresh, not on every request
	if err != nil {
		c.logf("catalog: refresh %s: %v; serving %s", id, err, e.p.Spec.Version)
		return
	}
	if p != nil {
		// The previous pack stays open for a while: requests that hold it
		// finish on it. Then it is closed and its file removed.
		old := e.p
		e.p, e.sha = p, v.SHA256
		e.retired = append(e.retired, old)
		retire := c.Retire
		if retire <= 0 {
			retire = 20 * time.Minute
		}
		time.AfterFunc(retire, func() { c.close(e, old) })
	}
}

// close closes a retired pack, unless Close already did.
func (c *Catalog) close(e *catalogEntry, old *persona.Persona) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for i, r := range e.retired {
		if r == old {
			e.retired = append(e.retired[:i], e.retired[i+1:]...)
			old.Close()
			os.Remove(old.Path())
			return
		}
	}
}

// open pulls v into Dir and opens it. One file per version: requests still
// holding the previous version keep reading it while the new one opens.
func (c *Catalog) open(ctx context.Context, v *Version) (*persona.Persona, error) {
	if err := os.MkdirAll(c.Dir, 0o755); err != nil {
		return nil, err
	}
	path := filepath.Join(c.Dir, v.PersonaID+"@"+v.Version+".persona")
	if _, _, err := c.Registry.Pull(ctx, v.PersonaID, v.Version, path); err != nil {
		return nil, err
	}
	p, err := persona.Open(path)
	if err != nil {
		return nil, err
	}
	if c.Configure != nil {
		if err := c.Configure(p); err != nil {
			p.Close()
			return nil, err
		}
	}
	return p, nil
}

func (c *Catalog) logf(format string, args ...any) {
	if c.Logf != nil {
		c.Logf(format, args...)
		return
	}
	log.Printf(format, args...)
}

// Prefetch opens personas ahead of their first request, workers at a time
// (default 4): ids, or every persona with a published version when ids is
// empty. It returns the errors of the ones it could not open.
func (c *Catalog) Prefetch(ctx context.Context, ids []string, workers int) error {
	if len(ids) == 0 {
		specs, err := c.List(ctx)
		if err != nil {
			return err
		}
		for _, s := range specs {
			ids = append(ids, s.ID)
		}
	}
	if workers <= 0 {
		workers = 4
	}
	var mu sync.Mutex
	var errs []error
	g, ctx := errgroup.WithContext(ctx)
	g.SetLimit(workers)
	for _, id := range ids {
		g.Go(func() error {
			if _, err := c.Persona(ctx, id); err != nil {
				mu.Lock()
				errs = append(errs, fmt.Errorf("%s: %w", id, err))
				mu.Unlock()
			}
			return nil // one persona failing does not stop the others
		})
	}
	g.Wait()
	return errors.Join(errs...)
}

// OpenPacks counts the packs the catalog holds open, retired ones included.
func (c *Catalog) OpenPacks() int {
	c.mu.Lock()
	entries := make([]*catalogEntry, 0, len(c.entries))
	for _, e := range c.entries {
		entries = append(entries, e)
	}
	c.mu.Unlock()
	n := 0
	for _, e := range entries {
		if e.mu.TryLock() { // an entry busy with its first download has nothing open yet
			if e.p != nil {
				n++
			}
			n += len(e.retired)
			e.mu.Unlock()
		}
	}
	return n
}

// List describes the personas that have a published version, from the
// registry's metadata: nothing is downloaded.
func (c *Catalog) List(ctx context.Context) ([]persona.Spec, error) {
	list, err := c.Registry.List(ctx)
	if err != nil {
		return nil, err
	}
	var specs []persona.Spec
	for _, e := range list {
		if e.LatestVersion != "" {
			specs = append(specs, persona.Spec{ID: e.ID, Version: e.LatestVersion, Name: e.Name, Role: e.Role})
		}
	}
	return specs, nil
}

// Close closes every pack the catalog opened.
func (c *Catalog) Close() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	var errs []error
	for id, e := range c.entries {
		e.mu.Lock()
		if e.p != nil {
			errs = append(errs, e.p.Close())
		}
		for _, r := range e.retired {
			errs = append(errs, r.Close())
		}
		e.retired = nil
		e.mu.Unlock()
		delete(c.entries, id)
	}
	return errors.Join(errs...)
}
