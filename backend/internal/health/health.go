// Package health serves GET /health: whether this tier can serve, for
// people and monitors, without an API key.
//
// It reports only what is safe to show anyone: the tier, version, region,
// uptime, whether this environment just started cold, which models are
// configured, how many packs are open, and whether the database answers.
// Never URLs, keys or persona ids.
//
// The database is pinged at most once per CacheFor (default 5 s), and
// concurrent requests share that ping, so polling /health cannot load Neon.
package health

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/sync/singleflight"
)

// Checker answers /health for one process.
type Checker struct {
	Tier    string // "lambda" or "ec2"
	Version string
	// Ping checks the database. Required.
	Ping func(ctx context.Context) error
	// OpenPacks counts the packs this process holds open. Optional.
	OpenPacks func() int
	// Models names the configured models by role ("chat", "embed",
	// "extract"); "" or "off" reports the role as off.
	Models   map[string]string
	CacheFor time.Duration

	started time.Time
	served  atomic.Bool // false until the first /health of this process
	group   singleflight.Group
	mu      sync.Mutex
	db      Check
	dbAt    time.Time
}

// Check is the result of one dependency check.
type Check struct {
	Status    string `json:"status"` // ok, down, off
	LatencyMS int64  `json:"latency_ms,omitempty"`
	Model     string `json:"model,omitempty"`
	Error     string `json:"error,omitempty"`
}

// Report is the /health body.
type Report struct {
	Status    string           `json:"status"` // ok, or down when the database does not answer
	Tier      string           `json:"tier"`
	Version   string           `json:"version"`
	Region    string           `json:"region,omitempty"`
	Function  string           `json:"function,omitempty"` // Lambda function name
	MemoryMB  string           `json:"memory_mb,omitempty"`
	UptimeS   int64            `json:"uptime_s"`
	ColdStart bool             `json:"cold_start"` // this process had served no /health before
	PacksOpen int              `json:"packs_open"`
	Checks    map[string]Check `json:"checks"`
	Time      time.Time        `json:"time"`
}

// New returns a Checker; call it when the process starts, so uptime counts
// from then.
func New(tier, version string, ping func(context.Context) error) *Checker {
	return &Checker{Tier: tier, Version: version, Ping: ping, started: time.Now()}
}

// ServeHTTP answers GET /health: 200 when the database answers, 503 when not.
func (c *Checker) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	rep := c.Report(r.Context())
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	status := http.StatusOK
	if rep.Status != "ok" {
		status = http.StatusServiceUnavailable
	}
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(rep)
}

// Report builds the health report.
func (c *Checker) Report(ctx context.Context) *Report {
	rep := &Report{
		Tier:      c.Tier,
		Version:   c.Version,
		Region:    os.Getenv("AWS_REGION"),
		Function:  os.Getenv("AWS_LAMBDA_FUNCTION_NAME"),
		MemoryMB:  os.Getenv("AWS_LAMBDA_FUNCTION_MEMORY_SIZE"),
		UptimeS:   int64(time.Since(c.started).Seconds()),
		ColdStart: !c.served.Swap(true),
		Checks:    map[string]Check{"database": c.database(ctx)},
		Time:      time.Now().UTC(),
	}
	if c.OpenPacks != nil {
		rep.PacksOpen = c.OpenPacks()
	}
	for role, model := range c.Models {
		if model == "" || model == "off" {
			rep.Checks[role] = Check{Status: "off"}
		} else {
			rep.Checks[role] = Check{Status: "ok", Model: model}
		}
	}
	rep.Status = "ok"
	if rep.Checks["database"].Status != "ok" {
		rep.Status = "down"
	}
	return rep
}

// database pings at most once per CacheFor; concurrent callers share a ping.
func (c *Checker) database(ctx context.Context) Check {
	every := c.CacheFor
	if every <= 0 {
		every = 5 * time.Second
	}
	c.mu.Lock()
	if !c.dbAt.IsZero() && time.Since(c.dbAt) < every {
		defer c.mu.Unlock()
		return c.db
	}
	c.mu.Unlock()
	v, _, _ := c.group.Do("db", func() (any, error) {
		// Not tied to one caller: the others wait for this ping too.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		start := time.Now()
		err := c.Ping(ctx)
		chk := Check{Status: "ok", LatencyMS: time.Since(start).Milliseconds()}
		if err != nil {
			// The kind of failure, not the driver's message: that may name hosts.
			chk = Check{Status: "down", Error: "the database did not answer"}
			if ctx.Err() != nil {
				chk.Error = "the database did not answer within 3 s"
			}
		}
		c.mu.Lock()
		c.db, c.dbAt = chk, time.Now()
		c.mu.Unlock()
		return chk, nil
	})
	return v.(Check)
}
